/**
 * src/agent/agentLoop.js
 * ----------------------
 * Core ReAct (Reason + Act) agent loop.
 *
 * The loop:
 *   1. Sends the conversation history to the LLM.
 *   2. If the LLM requests a tool call → run guardrails, optionally ask for
 *      human approval, execute the tool, and append results to history.
 *   3. If the LLM produces a final text answer → stream it token-by-token
 *      via SSE and return.
 *   4. Repeat up to MAX_ITERATIONS times.
 *
 * Export: runAgentLoop({ message, projectRoot, emit, waitForApproval })
 */

import { callLLM }             from './llmClient.js';
import { buildSystemPrompt }   from './systemPrompt.js';
import { checkAction }         from '../guardrails/enforcer.js';
import { allToolDefinitions,
         executeTool as dispatchTool } from '../tools/registry.js';
import crypto from 'crypto';

const MAX_ITERATIONS = parseInt(process.env.MAX_ITERATIONS || '10', 10);

// Delay (ms) between streaming individual word tokens to the frontend.
const TOKEN_STREAM_DELAY_MS = 30;

// ── Utility ───────────────────────────────────────────────────────────────────

/** Simple async sleep. */
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Stream a text string word-by-word via SSE `token` events.
 * A short delay between words makes the output feel like real-time generation.
 *
 * @param {string}   text  - Full text to stream.
 * @param {Function} emit  - SSE emit callback.
 */
async function streamTokens(text, emit) {
  const words = text.split(' ');
  for (let i = 0; i < words.length; i++) {
    // Re-attach the space that was stripped by split (except after the last word).
    const token = i < words.length - 1 ? words[i] + ' ' : words[i];
    emit('token', { content: token });
    await sleep(TOKEN_STREAM_DELAY_MS);
  }
}

// ── Main export ───────────────────────────────────────────────────────────────

/**
 * Run the ReAct agent loop for a single user message.
 *
 * @param {object}   options
 * @param {string}   options.message           - The user's raw message.
 * @param {string}   options.projectRoot       - Absolute path of the project root.
 * @param {Function} options.emit              - (eventType, data) → void  SSE sender.
 * @param {Function} options.waitForApproval   - async (requestId, action, description)
 *                                               → { approved: boolean }
 */
export async function runAgentLoop({ message, projectRoot, emit, waitForApproval }) {
  // ── Build initial conversation history ──────────────────────────────────
  const systemPrompt = buildSystemPrompt(projectRoot);

  const messages = [
    { role: 'system',  content: systemPrompt },
    { role: 'user',    content: message },
  ];

  let iteration = 0;

  // ── Main loop ────────────────────────────────────────────────────────────
  while (iteration < MAX_ITERATIONS) {
    iteration++;
    console.log(`[AgentLoop] Iteration ${iteration}/${MAX_ITERATIONS}`);

    // Step 1 — Tell the frontend the agent is thinking.
    emit('thinking', { content: `Step ${iteration}: Reasoning about the problem…` });

    // Step 2 — Ask the LLM what to do next.
    let assistantMessage;
    try {
      assistantMessage = await callLLM({
        messages,
        tools : allToolDefinitions,
        stream: false,
      });
    } catch (err) {
      console.error('[AgentLoop] LLM call failed:', err.message);
      emit('error', { message: `LLM error: ${err.message}` });
      return;
    }

    // Append the assistant's response to history so subsequent calls have context.
    messages.push(assistantMessage);

    // ── Branch A: The LLM wants to call one or more tools ─────────────────
    if (assistantMessage.tool_calls && assistantMessage.tool_calls.length > 0) {
      for (const toolCall of assistantMessage.tool_calls) {
        const toolName = toolCall.function?.name;
        let   toolArgs = {};

        // Parse tool arguments (the LLM sends them as a JSON string).
        try {
          toolArgs = JSON.parse(toolCall.function?.arguments || '{}');
        } catch (_) {
          toolArgs = {};
        }

        console.log(`[AgentLoop] Tool call: ${toolName}`, toolArgs);

        // Notify the frontend which tool is being invoked.
        emit('tool_call', { tool: toolName, args: toolArgs });

        // ── Guardrail check ─────────────────────────────────────────────
        const { safe, reason } = checkAction({ toolName, args: toolArgs });

        let toolResult;

        if (!safe) {
          // Generate a unique ID for this approval request.
          const requestId = crypto.randomUUID();

          console.warn(`[AgentLoop] Risky action detected — requesting approval. Reason: ${reason}`);

          // Pause and ask the user to approve/reject.
          const { approved } = await waitForApproval(
            requestId,
            toolName,
            reason || `Tool "${toolName}" requires human approval before execution.`
          );

          if (!approved) {
            // User rejected — record this in tool history and continue.
            toolResult = {
              error: 'Action rejected by user. The agent will not perform this operation.',
            };
            console.log(`[AgentLoop] Tool "${toolName}" rejected by user.`);
          } else {
            // Prototype limitation: even if approved, we block for safety.
            // In a production system you would implement a proper execution sandbox.
            console.log(`[AgentLoop] Tool "${toolName}" approved by user — but blocked (prototype limitation).`);
            toolResult = {
              error:
                'This action was approved by the user but cannot be executed in this prototype. ' +
                'Only read_file and search_files are executable in the current version.',
            };
          }
        } else {
          // ── Safe tool — execute it ─────────────────────────────────────
          try {
            toolResult = await dispatchTool(toolName, toolArgs, projectRoot);
            console.log(`[AgentLoop] Tool "${toolName}" succeeded.`);
          } catch (err) {
            console.error(`[AgentLoop] Tool "${toolName}" threw:`, err.message);
            toolResult = { error: `Tool execution error: ${err.message}` };
          }
        }

        // Notify the frontend of the tool result.
        emit('tool_result', {
          tool  : toolName,
          result: toolResult,
          ...(toolResult?.error ? { error: toolResult.error } : {}),
        });

        // Append tool result to the conversation history.
        // The OpenAI API requires a separate "tool" role message for each call.
        messages.push({
          role        : 'tool',
          tool_call_id: toolCall.id,
          content     : JSON.stringify(toolResult),
        });
      }

      // Continue looping — the LLM will process the tool results next.
      continue;
    }

    // ── Branch B: The LLM has produced a final text answer ────────────────
    const finalContent = assistantMessage.content;

    if (finalContent && finalContent.trim().length > 0) {
      console.log('[AgentLoop] Final answer received. Streaming tokens…');

      // Stream the answer word-by-word.
      await streamTokens(finalContent, emit);

      // Signal completion with the full content.
      emit('done', { fullContent: finalContent });
      return; // We're done.
    }

    // Edge case: the LLM returned neither tool calls nor text content.
    // This can happen with some models when context is too long.
    console.warn('[AgentLoop] LLM returned empty message. Treating as final answer.');
    emit('done', {
      fullContent: '*(The model returned an empty response. Try rephrasing your question.)*',
    });
    return;
  }

  // ── Max iterations reached ───────────────────────────────────────────────
  console.warn(`[AgentLoop] Reached MAX_ITERATIONS (${MAX_ITERATIONS}) without a final answer.`);
  emit('iteration_limit', {
    summary   : `The agent used all ${MAX_ITERATIONS} iterations without producing a final answer. ` +
                'Try a more specific question or increase MAX_ITERATIONS in your .env file.',
    iterations: MAX_ITERATIONS,
  });
}
