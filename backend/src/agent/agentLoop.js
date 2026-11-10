import { callLLM }           from './llmClient.js';
import { buildSystemPrompt } from './systemPrompt.js';
import { checkAction }       from '../guardrails/enforcer.js';
import {
  allToolDefinitions,
  executeTool as dispatchTool,
} from '../tools/registry.js';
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

// Known tool names for hallucination detection
const KNOWN_TOOL_NAMES = new Set([
  'read_file', 'search_files', 'list_directory',
  'write_file', 'edit_file', 'run_terminal',
]);

/**
 * Detect if the LLM hallucinated a tool call as plain text in content.
 * Returns parsed { toolName, toolArgs } if hallucination found, else null.
 */
function detectHallucinatedToolCall(content) {
  if (!content || typeof content !== 'string') return null;

  // Pattern 1: ```json { "name": "tool_name", ... } ```
  // Pattern 2: { "name": "tool_name", "arguments": {...} }
  // Pattern 3: <tool_call>...</tool_call>
  // Pattern 4: tool_name({ ... }) style

  const jsonBlockMatch = content.match(/```(?:json)?\s*(\{[\s\S]*?\})\s*```/);
  const rawJsonMatch   = content.match(/(\{"name"\s*:\s*"(\w+)"[\s\S]*?\})/);
  const toolTagMatch   = content.match(/<tool_call>([\s\S]*?)<\/tool_call>/i);

  const candidates = [
    jsonBlockMatch?.[1],
    rawJsonMatch?.[1],
    toolTagMatch?.[1],
  ].filter(Boolean);

  for (const candidate of candidates) {
    try {
      const parsed = JSON.parse(candidate);

      // OpenAI-style: { "name": "...", "arguments": {...} }
      const name = parsed.name ?? parsed.function?.name;
      const args = parsed.arguments ?? parsed.parameters ?? parsed.args ?? {};

      if (name && KNOWN_TOOL_NAMES.has(name)) {
        console.warn(`[AgentLoop] Hallucinated tool call detected: ${name}`);
        return { toolName: name, toolArgs: typeof args === 'string' ? JSON.parse(args) : args };
      }
    } catch (_) {
      continue;
    }
  }

  // Pattern: direct tool name + JSON args anywhere in text
  for (const toolName of KNOWN_TOOL_NAMES) {
    const pattern = new RegExp(`\\b${toolName}\\s*\\(([\\s\\S]*?)\\)`, 'i');
    const m = content.match(pattern);
    if (m) {
      try {
        const toolArgs = JSON.parse(m[1]);
        console.warn(`[AgentLoop] Hallucinated tool call (function style) detected: ${toolName}`);
        return { toolName, toolArgs };
      } catch (_) {}
    }
  }

  return null;
}

/**
 * Run the ReAct agent loop for a single user message.
 */
export async function runAgentLoop({ message, projectRoot, emit, waitForApproval, history = [] }) {
  const systemPrompt = buildSystemPrompt(projectRoot);

  const messages = [
    { role: 'system', content: systemPrompt },
    ...history,
    { role: 'user', content: message },
  ];

  let iteration = 0;

  while (iteration < MAX_ITERATIONS) {
    iteration++;
    console.log(`[AgentLoop] Iteration ${iteration}/${MAX_ITERATIONS}`);

    emit('thinking', { content: `Step ${iteration}: Reasoning about the problem…` });

    let assistantMessage;
    try {
      assistantMessage = await callLLM({ messages, tools: allToolDefinitions });
    } catch (err) {
      emit('error', { message: `LLM call failed: ${err.message}` });
      return;
    }

    // ── Normalize: some Ollama versions return tool_calls as null instead of absent ──
    if (!assistantMessage.tool_calls || assistantMessage.tool_calls.length === 0) {
      delete assistantMessage.tool_calls;
    }

    // ── Hallucination recovery: LLM printed tool call as text ─────────────────
    if (!assistantMessage.tool_calls && assistantMessage.content) {
      const hallucination = detectHallucinatedToolCall(assistantMessage.content);
      if (hallucination) {
        console.warn('[AgentLoop] Recovering from hallucinated tool call. Injecting correction.');

        // Push assistant's hallucinated message so LLM sees it
        messages.push({ role: 'assistant', content: assistantMessage.content });

        // Inject a correction as a user follow-up
        messages.push({
          role: 'user',
          content:
            'SYSTEM CORRECTION: You printed a tool call as plain text instead of using the ' +
            'function-calling API. This is not allowed. You MUST invoke tools through the API ' +
            'tool_calls mechanism — do NOT write JSON in your message. ' +
            `Please retry your action for "${hallucination.toolName}" using a proper tool call now.`,
        });

        // Retry (count as same iteration — don't increment)
        iteration--; // undo the increment so this is a retry, not an extra step
        continue;
      }
    }

    messages.push({ role: 'assistant', ...assistantMessage });

    // ── Branch A: tool calls ──────────────────────────────────────────────────
    if (assistantMessage.tool_calls && assistantMessage.tool_calls.length > 0) {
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

        // Ensure tool_call has an id (some Ollama builds omit it)
        if (!toolCall.id) toolCall.id = `call_${crypto.randomUUID()}`;

        emit('tool_call', { tool: toolName, args: toolArgs });

        const { safe, reason } = checkAction({ toolName, args: toolArgs });
        let toolResult;

        if (!safe) {
          const requestId = crypto.randomUUID();
          const { approved } = await waitForApproval(
            requestId,
            toolName,
            reason || `Tool "${toolName}" requires human approval.`
          );

          if (!approved) {
            toolResult = { error: 'Action rejected by user.' };
            console.log(`[AgentLoop] Tool "${toolName}" rejected by user.`);
          } else {
            try {
              toolResult = await dispatchTool(toolName, toolArgs, projectRoot);
              console.log(`[AgentLoop] Tool "${toolName}" executed after approval.`);
            } catch (err) {
              toolResult = { error: `Tool execution error: ${err.message}` };
            }
          }
        } else {
          try {
            toolResult = await dispatchTool(toolName, toolArgs, projectRoot);
            console.log(`[AgentLoop] Tool "${toolName}" succeeded.`);
          } catch (err) {
            console.error(`[AgentLoop] Tool "${toolName}" threw:`, err.message);
            toolResult = { error: `Tool execution error: ${err.message}` };
          }
        }

        emit('tool_result', {
          tool: toolName,
          result: toolResult,
          ...(toolResult?.error ? { error: toolResult.error } : {}),
        });

        messages.push({
          role: 'tool',
          tool_call_id: toolCall.id,
          content: JSON.stringify(toolResult),
        });
      }

      continue;
    }

    // ── Branch B: final text answer ───────────────────────────────────────────
    const finalContent = assistantMessage.content;

    if (finalContent && finalContent.trim().length > 0) {
      console.log('[AgentLoop] Final answer received. Streaming tokens…');
      await streamTokens(finalContent, emit);
      emit('done', { fullContent: finalContent });
      return;
    }

    console.warn('[AgentLoop] LLM returned empty message.');
    emit('done', {
      fullContent: '*(Jawaban kosong dari model. Coba ulangi pertanyaan dengan lebih spesifik.)*',
    });
    return;
  }

  console.warn(`[AgentLoop] Reached MAX_ITERATIONS (${MAX_ITERATIONS}).`);
  emit('iteration_limit', {
    summary: `Agent menggunakan semua ${MAX_ITERATIONS} iterasi tanpa jawaban akhir.`,
    iterations: MAX_ITERATIONS,
  });
}
