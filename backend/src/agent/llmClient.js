/**
 * src/agent/llmClient.js
 * ----------------------
 * Thin client for any OpenAI-compatible chat-completions API
 * (e.g., Ollama served at /v1/chat/completions).
 *
 * Responsibilities:
 *  - Construct and POST the request payload.
 *  - Parse and return the assistant message object from the response.
 *  - Throw descriptive errors on network or HTTP failures.
 */

import fetch from 'node-fetch';
// AbortController is a global in Node.js v18+ — no import needed.

const LLM_BASE_URL       = process.env.LLM_BASE_URL       || 'http://localhost:11434';
const MODEL_NAME         = process.env.MODEL_NAME         || 'qwen2.5-coder:7b';
const REQUEST_TIMEOUT_MS = parseInt(process.env.REQUEST_TIMEOUT_MS || '60000', 10);

/**
 * Send a chat-completion request to the configured LLM endpoint.
 *
 * @param {object}   options
 * @param {Array}    options.messages  - Full conversation history in OpenAI format.
 * @param {Array}    [options.tools]   - Array of OpenAI tool-definition objects.
 * @param {boolean}  [options.stream]  - Whether to request a streaming response.
 *                                       Currently only stream=false is used in the
 *                                       agent loop (we read tool calls from the full
 *                                       response object).
 *
 * @returns {Promise<object>} The assistant message object: { role, content, tool_calls? }
 * @throws  {Error}           On network failure, HTTP error, or malformed response.
 */
export async function callLLM({ messages, tools = [], stream = false }) {
  const url = `${LLM_BASE_URL}/v1/chat/completions`;

  // Build the request payload in the OpenAI chat-completions format.
  const payload = {
    model: MODEL_NAME,
    messages,
    stream,
  };

  // Only attach tools when the caller provides them; some local models
  // reject an empty tools array.
  if (tools && tools.length > 0) {
    payload.tools       = tools;
    payload.tool_choice = 'auto'; // Let the model decide when to call a tool.
  }

  // Abort the fetch if the LLM takes too long.
  const controller = new AbortController();
  const timer      = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  let response;
  try {
    response = await fetch(url, {
      method : 'POST',
      headers: { 'Content-Type': 'application/json' },
      body   : JSON.stringify(payload),
      signal : controller.signal,
    });
  } catch (err) {
    if (err.name === 'AbortError') {
      throw new Error(
        `LLM request timed out after ${REQUEST_TIMEOUT_MS}ms. ` +
        `Check that ${LLM_BASE_URL} is reachable and responding.`
      );
    }
    throw new Error(`Network error while contacting LLM at ${url}: ${err.message}`);
  } finally {
    clearTimeout(timer);
  }

  // Check for HTTP-level errors.
  if (!response.ok) {
    let body = '';
    try { body = await response.text(); } catch (_) { /* ignore */ }
    throw new Error(
      `LLM returned HTTP ${response.status} ${response.statusText}. ` +
      `URL: ${url}. Body: ${body.slice(0, 300)}`
    );
  }

  // Parse the JSON response.
  let data;
  try {
    data = await response.json();
  } catch (err) {
    throw new Error(`Failed to parse LLM JSON response: ${err.message}`);
  }

  // Validate structure.
  if (!data.choices || !Array.isArray(data.choices) || data.choices.length === 0) {
    throw new Error(
      `Unexpected LLM response shape — "choices" array missing or empty. ` +
      `Response: ${JSON.stringify(data).slice(0, 300)}`
    );
  }

  const message = data.choices[0].message;
  if (!message) {
    throw new Error('LLM response choices[0].message is missing.');
  }

  return message; // { role: "assistant", content: string|null, tool_calls?: [...] }
}
