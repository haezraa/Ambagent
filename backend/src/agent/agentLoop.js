import { callLLM }           from './llmClient.js';
import { buildSystemPrompt } from './systemPrompt.js';
import { checkAction, resolveApprovalMode, validatePath } from '../guardrails/enforcer.js';
import {
  allToolDefinitions,
  executeTool as dispatchTool,
} from '../tools/registry.js';
import { createSnapshot } from '../utils/snapshots.js';
import { clampToolText } from '../utils/webTools.js';
import { loadProjectRules } from '../utils/projectRules.js';
import fs from 'fs';
import path from 'path';
import { saveRawMessage }    from '../db/queries.js';
import crypto from 'crypto';

const MAX_ITERATIONS = parseInt(process.env.MAX_ITERATIONS || '10', 10);
const TOKEN_STREAM_DELAY_MS = 30;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function streamTokens(text, emit) {
  const words = text.split(' ');
  for (let i = 0; i < words.length; i++) {
    const token = i < words.length - 1 ? words[i] + ' ' : words[i];
    emit('token', { content: token });
    await sleep(TOKEN_STREAM_DELAY_MS);
  }
}

const KNOWN_TOOL_NAMES = new Set([
  'read_file', 'search_files', 'list_directory',
  'write_file', 'edit_file', 'run_terminal', 'delete_file',
]);

/**
 * Hard intercept: scan content for ANY embedded JSON tool calls, extract ALL of
 * them, strip them from the text, and return synthetic tool_calls + cleaned content.
 *
 * Handles every format Qwen/Ollama has been observed to emit:
 *   • ```json {"name": "...", "arguments": {...}} ```
 *   • {"name": "...", "arguments": {...}}   (bare JSON)
 *   • <tool_call>{"name": "...", ...}</tool_call>
 *   • [{"name": "...", ...}, ...]           (array of calls)
 *   • {"function": {"name": "...", "arguments": ...}}
 *
 * @returns {{ toolCalls: Array|null, cleanedContent: string }}
 */
function hardInterceptToolCalls(content) {
  if (!content || typeof content !== 'string') {
    return { toolCalls: null, cleanedContent: content };
  }

  const found = [];    // { toolName, toolArgs, raw: string }
  let work = content;

  // ── Extractor: try to parse a JSON blob and pull name+args from it ──────────
  function tryExtract(jsonStr, rawToStrip) {
    let parsed;
    try { parsed = JSON.parse(jsonStr); } catch { return false; }

    // Could be an array of calls
    const items = Array.isArray(parsed) ? parsed : [parsed];

    let anyFound = false;
    for (const item of items) {
      const name = item.name ?? item.function?.name;
      let   args = item.arguments ?? item.parameters ?? item.args
                ?? item.function?.arguments ?? {};

      if (!name || !KNOWN_TOOL_NAMES.has(name)) continue;
      if (typeof args === 'string') {
        try { args = JSON.parse(args); } catch { args = {}; }
      }

      found.push({ toolName: name, toolArgs: args, raw: rawToStrip });
      anyFound = true;
    }
    return anyFound;
  }

  // ── Pass 1: fenced code blocks  ```json ... ``` ───────────────────────────
  work = work.replace(/```(?:json|tool_call)?\s*([\s\S]*?)```/gi, (match, inner) => {
    if (tryExtract(inner.trim(), match)) return '';   // strip on hit
    return match;                                     // keep on miss
  });

  // ── Pass 2: <tool_call>...</tool_call> tags ───────────────────────────────
  work = work.replace(/<tool_call>([\s\S]*?)<\/tool_call>/gi, (match, inner) => {
    if (tryExtract(inner.trim(), match)) return '';
    return match;
  });

  // ── Pass 3: bare JSON objects/arrays anywhere in the remaining text ────────
  // Scan left-to-right for { or [ and try progressively longer substrings.
  const stripped3 = [];
  let i = 0;
  while (i < work.length) {
    const ch = work[i];
    if (ch !== '{' && ch !== '[') { stripped3.push(ch); i++; continue; }

    let matched = false;
    // Try from longest to shortest brace-balanced substring starting at i
    let depth = 0;
    for (let j = i; j < work.length; j++) {
      if (work[j] === ch || (ch === '[' ? work[j] === '[' : work[j] === '{')) depth++;
      if (work[j] === (ch === '[' ? ']' : '}')) { depth--; }
      if (depth === 0) {
        const slice = work.slice(i, j + 1);
        if (tryExtract(slice, slice)) {
          i = j + 1;  // skip past entire JSON blob
          matched = true;
          break;
        }
        break; // give up on this brace — not valid JSON for us
      }
    }
    if (!matched) { stripped3.push(ch); i++; }
  }
  work = stripped3.join('');

  if (found.length === 0) return { toolCalls: null, cleanedContent: content };

  console.warn(`[HardIntercept] Extracted ${found.length} tool call(s) from content:`,
    found.map((f) => f.toolName).join(', '));

  // Build synthetic tool_calls array in OpenAI format
  const toolCalls = found.map((f) => ({
    id      : `call_${crypto.randomUUID()}`,
    type    : 'function',
    function: {
      name     : f.toolName,
      arguments: JSON.stringify(f.toolArgs),
    },
  }));

  // Clean up leftover blank lines from stripped JSON
  const cleanedContent = work.replace(/\n{3,}/g, '\n\n').trim() || null;

  return { toolCalls, cleanedContent };
}

/**
 * Run the ReAct agent loop for a single user message.
 *
 * @param {object}   options
 * @param {string}   options.message
 * @param {string}   options.projectRoot
 * @param {Function} options.emit
 * @param {Function} options.waitForApproval
 * @param {Array}    [options.history]    - Prior messages loaded from DB (full [OI] format).
 * @param {string}   [options.sessionId]  - If provided, every message is persisted to DB.
 * @param {Array}    [options.images]     - Image metadata [{ url, filename, mimeType }] for the user turn.
 * @param {AbortSignal} [options.signal]  - Aborted when the client disconnects (Stop button).
 * @param {'manual'|'smart'|'off'} [options.approvalMode] - Whether risky tools wait for a dialog.
 * @param {object}   [options.timeline]   - Turn timeline recorder (utils/turnTimeline.js); its
 *                                          payload rides on the answer row so a reload rebuilds the
 *                                          same thought blocks, tool steps and timestamp.
 */
export async function runAgentLoop({ message, images = [], projectRoot, emit, waitForApproval, history = [], sessionId = null, provider, model, signal, approvalMode = 'manual', maxToolSteps, globalSystemPrompt = '', maxTokens, timeline = null }) {
  const mode = resolveApprovalMode(approvalMode);
  // Batas langkah tool dari Pengaturan aplikasi (5–100); fallback env/legacy.
  const maxIterations = Number.isInteger(maxToolSteps) && maxToolSteps > 0 ? maxToolSteps : MAX_ITERATIONS;
  // Circuit breaker for web tools: reset on success, tripped after two
  // consecutive failures so the model stops burning steps and provider tokens
  // on retries it cannot win (see the check in the tool loop below).
  let webToolFailures = 0;
  // buildSystemPrompt appends the workspace rules section; log what was picked up
  // so a silent miss (wrong root, file elsewhere) is visible in the console.
  const projectRules = loadProjectRules(projectRoot);
  if (projectRules.combinedText) {
    console.log(`[AgentLoop] Project rules dimuat — AMBAGENT.md: ${projectRules.ambagentMd ? 'ya' : 'tidak'}, AGENTS.md: ${projectRules.agentsMd ? 'ya' : 'tidak'}.`);
  }
  const systemPrompt = buildSystemPrompt(projectRoot, globalSystemPrompt);

  const messages = [
    { role: 'system', content: systemPrompt },
    ...history,
    {
      role: 'user',
      content: message,
      // llmClient turns this into a multimodal content array at request time.
      ...(Array.isArray(images) && images.length > 0 ? { images } : {}),
    },
  ];

  // Fire-and-forget DB persist — errors are logged but never crash the loop.
  // `meta` is the turn timeline; it is only worth storing on a bubble the user
  // will see again after a reload (the answer row), never on an intermediate
  // `tool_calls` row — the row that follows it carries the complete timeline.
  const persist = (msgObject, meta = null) => {
    if (!sessionId) return;
    saveRawMessage(sessionId, msgObject, meta)
      .then((messageId) => {
        // Only roles that own a bubble: a tool row rides on the streaming
        // answer's bubble and would clobber its id.
        const isBubble = msgObject.role === 'assistant' || msgObject.role === 'user';
        if (messageId && isBubble) emit('message_saved', { role: msgObject.role, messageId });
      })
      .catch((err) => console.warn('[AgentLoop] DB persist failed:', err.message));
  };

  const turnMeta = () => (timeline ? timeline.meta() : null);
  // A failed turn: mark the row UI-only (`isError`) and keep whatever timeline
  // already streamed (the `Thought for Xs` block before the failure), so the
  // red bubble and its timeline survive a reload.
  const errorMeta = () => ({ isError: true, timeline: timeline?.meta()?.timeline || [] });

  // Tools whose effect must be undoable from the diff card.
  const SNAPSHOT_TOOLS = new Set(['write_file', 'edit_file', 'delete_file']);

  /**
   * Snapshot the target file BEFORE the tool touches it.
   * Runs after path validation and after approval, so a rejected call leaves
   * no orphan snapshot. Failures never block the tool — they only lose undo.
   */
  const snapshotBefore = async (toolName, toolArgs) => {
    if (!SNAPSHOT_TOOLS.has(toolName)) return null;

    const { valid, resolvedPath, resolvedRoot } = validatePath(toolArgs?.path, projectRoot);
    if (!valid) return null;

    let previousContent = null;
    try {
      const stat = await fs.promises.stat(resolvedPath);
      if (!stat.isFile()) return null;   // directories are not restorable
      previousContent = await fs.promises.readFile(resolvedPath, 'utf8');
    } catch (_) {
      previousContent = null;            // new file
    }

    try {
      const { snapshotId } = await createSnapshot({
        projectRoot  : resolvedRoot,
        relativePath : path.relative(resolvedRoot, resolvedPath).replace(/\\/g, '/'),
        existedBefore: previousContent !== null,
        previousContent,
      });
      return snapshotId;
    } catch (err) {
      console.warn('[AgentLoop] Snapshot failed:', err.message);
      return null;
    }
  };

  let iteration = 0;

  while (iteration < maxIterations) {
    iteration++;
    console.log(`[AgentLoop] Iteration ${iteration}/${maxIterations}`);

    // Client pressed Stop — exit quietly; whatever already streamed stays put.
    if (signal?.aborted) {
      console.log('[AgentLoop] Aborted by client before iteration.');
      return;
    }

    emit('thinking', { content: `Step ${iteration}: Reasoning about the problem…` });

    let assistantMessage;
    try {
      assistantMessage = await callLLM({ messages, tools: allToolDefinitions, provider, model, signal, maxTokens });
    } catch (err) {
      if (signal?.aborted || err.code === 'aborted' || err.name === 'AbortError') {
        console.log('[AgentLoop] LLM call aborted by client.');
        return;
      }
      const errorText = `LLM call failed: ${err.message}`;
      // Persist as a UI-only error bubble (filtered out of getHistory via meta.isError).
      persist({ role: 'assistant', content: errorText }, errorMeta());
      emit('error', { message: errorText });
      return;
    }

    // ── Normalize null/empty tool_calls from Ollama ───────────────────────────
    if (!assistantMessage.tool_calls || assistantMessage.tool_calls.length === 0) {
      delete assistantMessage.tool_calls;
    }

    // ── HARD INTERCEPT: extract tool calls embedded in content text ───────────
    if (!assistantMessage.tool_calls && assistantMessage.content) {
      const { toolCalls, cleanedContent } = hardInterceptToolCalls(assistantMessage.content);
      if (toolCalls) {
        assistantMessage.tool_calls = toolCalls;
        assistantMessage.content    = cleanedContent;
      }
    }

    // Build the full assistant message object and push to in-memory history
    const assistantMsg = { role: 'assistant', ...assistantMessage };
    messages.push(assistantMsg);

    // ── Branch A: tool calls ──────────────────────────────────────────────────
    if (assistantMessage.tool_calls && assistantMessage.tool_calls.length > 0) {
      // Persist the assistant message WITH tool_calls so next turn has full context
      persist(assistantMsg);

      // Assistant prose that precedes the tool calls ("Baik, saya akan
      // buatkan...") is streamed as its own `text` step so it renders in
      // chronological order — above the Write/Edit card it introduces — and the
      // recorded timeline replays it there after a reload instead of dropping
      // it to the bottom of the turn as the closing answer. (The final answer
      // still streams as `token`, so the two never overlap.)
      const intro = typeof assistantMessage.content === 'string' ? assistantMessage.content.trim() : '';
      if (intro) emit('text', { content: intro });

      for (const toolCall of assistantMessage.tool_calls) {
        const toolName = toolCall.function?.name;
        if (!toolName) {
          console.warn('[AgentLoop] tool_call missing function.name, skipping.');
          continue;
        }

        let toolArgs;
        try {
          const raw = toolCall.function.arguments;
          toolArgs = typeof raw === 'string' ? JSON.parse(raw) : (raw ?? {});
        } catch (_) {
          toolArgs = {};
        }

        if (!toolCall.id) toolCall.id = `call_${crypto.randomUUID()}`;

        // Circuit breaker: two consecutive web-tool failures in this turn means
        // retrying cannot change the outcome (dead host, rate limit, blocked
        // search) — hand the model a stop instruction instead of another call.
        const isWebTool = toolName === 'webfetch'
          || toolName === 'websearch'
          || toolName === 'websearch_websearch'
          || toolName.startsWith('mcp__websearch__');
        if (isWebTool && webToolFailures >= 2) {
          const stopped = { error: 'Web tools failed repeatedly this turn. Stop calling them and answer with what you already have.' };
          console.log(`[AgentLoop] ${toolName} skipped — web-tool circuit breaker open.`);
          emit('tool_result', { tool: toolName, result: stopped, error: stopped.error });
          const stopMsg = { role: 'tool', tool_call_id: toolCall.id, content: JSON.stringify(stopped) };
          messages.push(stopMsg);
          persist(stopMsg);
          continue;
        }

        emit('tool_call', { tool: toolName, args: toolArgs });

        const { requireApproval, reason } = checkAction({ toolName, args: toolArgs, approvalMode: mode });
        let toolResult;

        // Single dispatch path: snapshot first, then run, then tag the result.
        const execWithSnapshot = async () => {
          const snapshotId = await snapshotBefore(toolName, toolArgs);
          const result = await dispatchTool(toolName, toolArgs, projectRoot);
          if (snapshotId && result && typeof result === 'object' && !result.error) {
            if (result.diff) result.diff.snapshotId = snapshotId;
            else result.snapshotId = snapshotId;
          }
          return result;
        };

        if (requireApproval) {
          const requestId = crypto.randomUUID();
          const { approved } = await waitForApproval(
            requestId,
            toolName,
            reason || `Tool "${toolName}" requires human approval.`,
            toolArgs
          );

          if (!approved) {
            toolResult = { error: 'Action rejected by user.' };
            console.log(`[AgentLoop] Tool "${toolName}" rejected by user.`);
          } else {
            try {
              toolResult = await execWithSnapshot();
              console.log(`[AgentLoop] Tool "${toolName}" executed after approval.`);
            } catch (err) {
              toolResult = { error: `Tool execution error: ${err.message}` };
            }
          }
        } else {
          try {
            toolResult = await execWithSnapshot();
            console.log(`[AgentLoop] Tool "${toolName}" succeeded.`);
          } catch (err) {
            console.error(`[AgentLoop] Tool "${toolName}" threw:`, err.message);
            toolResult = { error: `Tool execution error: ${err.message}` };
          }
        }

        if (isWebTool) {
          if (toolResult?.error) webToolFailures += 1;
          else webToolFailures = 0;
          // Token budget: a full page would blow the provider's per-minute cap
          // before the model can use it, so trim what the model receives.
          if (typeof toolResult?.output === 'string') {
            const trimmed = clampToolText(toolResult.output);
            if (trimmed !== toolResult.output) {
              toolResult.output = trimmed;
              toolResult.truncated = true;
            }
          }
        }

        emit('tool_result', {
          tool  : toolName,
          result: toolResult,
          ...(toolResult?.error ? { error: toolResult.error } : {}),
        });

        const toolMsg = {
          role        : 'tool',
          tool_call_id: toolCall.id,
          content     : JSON.stringify(toolResult),
        };
        messages.push(toolMsg);
        // Persist tool result message so the next turn sees what the tool returned
        persist(toolMsg);
      }

      continue;
    }

    // ── Branch B: final text answer ───────────────────────────────────────────
    const finalContent = assistantMessage.content;

    if (finalContent && finalContent.trim().length > 0) {
      console.log('[AgentLoop] Final answer received. Streaming tokens…');
      // Persist the final assistant text message together with this turn's
      // timeline, so a page reload rebuilds the identical vertical timeline.
      persist({ role: 'assistant', content: finalContent }, turnMeta());
      await streamTokens(finalContent, emit);
      emit('done', { fullContent: finalContent });
      return;
    }

    console.warn('[AgentLoop] LLM returned empty message.');
    const emptyText = '*(Jawaban kosong dari model. Coba ulangi pertanyaan dengan lebih spesifik.)*';
    persist({ role: 'assistant', content: emptyText }, turnMeta());
    emit('done', { fullContent: emptyText });
    return;
  }

  console.warn(`[AgentLoop] Reached maxIterations (${maxIterations}).`);
  const limitText = `⚠️ Batas langkah tool tercapai (${maxIterations}x). Agent berhenti tanpa jawaban akhir — coba pecah permintaan menjadi langkah yang lebih kecil.`;
  persist({ role: 'assistant', content: limitText }, turnMeta());
  emit('iteration_limit', {
    summary   : `Agent menggunakan semua ${maxIterations} langkah tool tanpa jawaban akhir.`,
    iterations: maxIterations,
  });
}
