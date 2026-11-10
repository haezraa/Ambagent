import fetch from 'node-fetch';

const LLM_BASE_URL       = process.env.LLM_BASE_URL       || 'http://localhost:11434';
const MODEL_NAME         = process.env.MODEL_NAME         || 'qwen2.5-coder:7b';
const REQUEST_TIMEOUT_MS = parseInt(process.env.REQUEST_TIMEOUT_MS || '60000', 10);

/**
 * Send a chat-completion request to any OpenAI-compatible endpoint (e.g. Ollama).
 *
 * @param {object}  options
 * @param {Array}   options.messages  - Full conversation history.
 * @param {Array}   [options.tools]   - OpenAI tool-definition objects.
 * @param {boolean} [options.stream]  - Unused; kept for API symmetry.
 *
 * @returns {Promise<{ role: string, content: string|null, tool_calls?: Array }>}
 */
export async function callLLM({ messages, tools = [], stream = false }) {
  const url = `${LLM_BASE_URL}/v1/chat/completions`;

  const payload = {
    model: MODEL_NAME,
    messages,
    stream: false,       // agent loop always reads full response
    temperature: 0.1,    // lower temp → less hallucination
  };

  if (tools && tools.length > 0) {
    payload.tools = tools;
    // 'auto' lets the model decide; keeps final-answer flow working.
    // If the model ignores this and prints JSON anyway, agentLoop will recover.
    payload.tool_choice = 'auto';
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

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
        `LLM timed out after ${REQUEST_TIMEOUT_MS}ms. ` +
        `Check that ${LLM_BASE_URL} is reachable.`
      );
    }
    throw new Error(`Network error contacting LLM at ${url}: ${err.message}`);
  } finally {
    clearTimeout(timer);
  }

  if (!response.ok) {
    let body = '';
    try { body = await response.text(); } catch (_) {}
    throw new Error(
      `LLM HTTP ${response.status} ${response.statusText}. ` +
      `URL: ${url}. Body: ${body.slice(0, 300)}`
    );
  }

  let data;
  try {
    data = await response.json();
  } catch (err) {
    throw new Error(`Failed to parse LLM JSON response: ${err.message}`);
  }

  if (!data.choices || !Array.isArray(data.choices) || data.choices.length === 0) {
    throw new Error(
      `Unexpected LLM response — "choices" missing or empty. ` +
      `Response: ${JSON.stringify(data).slice(0, 300)}`
    );
  }

  const message = data.choices[0].message;
  if (!message) throw new Error('LLM response choices[0].message is missing.');

  // ── Normalize Ollama quirks ─────────────────────────────────────────────────
  // Some Ollama builds return tool_calls: null instead of omitting the field.
  if (message.tool_calls === null || (Array.isArray(message.tool_calls) && message.tool_calls.length === 0)) {
    delete message.tool_calls;
  }

  // Some builds wrap tool args as an already-parsed object instead of a JSON string.
  if (Array.isArray(message.tool_calls)) {
    message.tool_calls = message.tool_calls.map((tc) => {
      if (tc.function && typeof tc.function.arguments === 'object' && tc.function.arguments !== null) {
        return {
          ...tc,
          function: {
            ...tc.function,
            arguments: JSON.stringify(tc.function.arguments),
          },
        };
      }
      return tc;
    });
  }

  console.log(
    '[LLM] finish_reason:', data.choices[0].finish_reason,
    '| tool_calls:', message.tool_calls?.length ?? 0,
    '| content length:', message.content?.length ?? 0
  );

  return message;
}
