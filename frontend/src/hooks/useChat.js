import { useState, useRef, useCallback } from 'react';

/**
 * Generates a unique session ID that persists for the lifetime of the page.
 * Uses crypto.randomUUID() when available, falls back to a manual UUID v4.
 * @returns {string}
 */
function generateSessionId() {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) {
    return crypto.randomUUID();
  }
  // Polyfill for environments without crypto.randomUUID
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

/**
 * Parses a single SSE chunk buffer into an array of { event, data } objects.
 * SSE format:  "event: <name>\ndata: <json>\n\n"
 *
 * @param {string} buffer - Raw text chunk from the SSE stream
 * @returns {{ event: string, data: any }[]}
 */
function parseSseChunk(buffer) {
  const results = [];
  // Split on double-newline to get individual SSE messages
  const messages = buffer.split(/\n\n+/);

  for (const message of messages) {
    if (!message.trim()) continue;

    let eventName = 'message';
    let dataStr = '';

    const lines = message.split('\n');
    for (const line of lines) {
      if (line.startsWith('event:')) {
        eventName = line.slice('event:'.length).trim();
      } else if (line.startsWith('data:')) {
        dataStr = line.slice('data:'.length).trim();
      }
    }

    if (!dataStr) continue;

    let parsed;
    try {
      parsed = JSON.parse(dataStr);
    } catch {
      // If not valid JSON, treat the raw string as the value
      parsed = { content: dataStr };
    }

    results.push({ event: eventName, data: parsed });
  }

  return results;
}

/**
 * useChat — Custom hook managing all chat state and SSE streaming logic.
 *
 * @returns {{
 *   messages: Array<{
 *     id: string,
 *     role: 'user'|'assistant',
 *     content: string,
 *     status: 'complete'|'streaming'|'error',
 *     toolTrace: Array
 *   }>,
 *   isLoading: boolean,
 *   pendingApproval: null | { requestId: string, action: string, description: string },
 *   sendMessage: (text: string) => Promise<void>,
 *   approveAction: (requestId: string, approved: boolean) => Promise<void>
 * }}
 */
export function useChat() {
  const [messages, setMessages] = useState([]);
  const [isLoading, setIsLoading] = useState(false);
  const [pendingApproval, setPendingApproval] = useState(null);

  // sessionId is stable for the lifetime of the page
  const sessionId = useRef(generateSessionId()).current;

  // Ref to hold the ID of the currently streaming assistant message
  // so we can update it without stale closure issues
  const streamingMsgId = useRef(null);

  /**
   * Immutably updates a specific message in the messages array.
   * @param {string} id - Message ID to update
   * @param {(prev: object) => object} updater - Function returning the updated message
   */
  const updateMessage = useCallback((id, updater) => {
    setMessages((prev) =>
      prev.map((msg) => (msg.id === id ? updater(msg) : msg))
    );
  }, []);

  /**
   * sendMessage — Adds user message, creates a streaming assistant placeholder,
   * then opens a streaming fetch to POST /api/chat and processes all SSE events.
   *
   * @param {string} text - The user's raw message text
   */
  const sendMessage = useCallback(
    async (text) => {
      const trimmed = text.trim();
      if (!trimmed || isLoading) return;

      // ── 1. Add the user message ──────────────────────────────────────────
      const userId = generateSessionId();
      const userMsg = {
        id: userId,
        role: 'user',
        content: trimmed,
        status: 'complete',
        toolTrace: [],
      };

      // ── 2. Add streaming assistant placeholder ───────────────────────────
      const assistantId = generateSessionId();
      streamingMsgId.current = assistantId;
      const assistantMsg = {
        id: assistantId,
        role: 'assistant',
        content: '',
        status: 'streaming',
        toolTrace: [],
      };

      setMessages((prev) => [...prev, userMsg, assistantMsg]);
      setIsLoading(true);

      try {
        // ── 3. Open the streaming fetch ──────────────────────────────────
        const response = await fetch('/api/chat', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ sessionId, message: trimmed }),
        });

        if (!response.ok) {
          throw new Error(`Server responded with ${response.status}: ${response.statusText}`);
        }

        if (!response.body) {
          throw new Error('Response body is null — SSE stream unavailable.');
        }

        // ── 4. Read the stream ───────────────────────────────────────────
        const reader = response.body.getReader();
        const decoder = new TextDecoder('utf-8');
        let buffer = '';

        // eslint-disable-next-line no-constant-condition
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;

          buffer += decoder.decode(value, { stream: true });

          // SSE messages are terminated by double newline; process complete messages
          // but keep any incomplete tail in buffer
          const lastDoubleNewline = buffer.lastIndexOf('\n\n');
          if (lastDoubleNewline === -1) continue; // wait for more data

          const complete = buffer.slice(0, lastDoubleNewline + 2);
          buffer = buffer.slice(lastDoubleNewline + 2);

          const events = parseSseChunk(complete);

          // ── 5. Handle each SSE event ───────────────────────────────────
          for (const { event, data } of events) {
            const msgId = streamingMsgId.current;

            switch (event) {
              // ── Thinking step ──────────────────────────────────────────
              case 'thinking':
                updateMessage(msgId, (msg) => ({
                  ...msg,
                  toolTrace: [
                    ...msg.toolTrace,
                    { type: 'thinking', content: data.content ?? '' },
                  ],
                }));
                break;

              // ── Tool invocation ────────────────────────────────────────
              case 'tool_call':
                updateMessage(msgId, (msg) => ({
                  ...msg,
                  toolTrace: [
                    ...msg.toolTrace,
                    { type: 'tool_call', tool: data.tool, args: data.args },
                  ],
                }));
                break;

              // ── Tool result ────────────────────────────────────────────
              case 'tool_result':
                updateMessage(msgId, (msg) => ({
                  ...msg,
                  toolTrace: [
                    ...msg.toolTrace,
                    {
                      type: 'tool_result',
                      tool: data.tool,
                      result: data.result,
                      error: data.error,
                    },
                  ],
                }));
                break;

              // ── Approval required ──────────────────────────────────────
              case 'approval_required':
                setPendingApproval({
                  requestId: data.requestId,
                  action: data.action,
                  description: data.description,
                });
                break;

              // ── Streaming token ────────────────────────────────────────
              case 'token':
                updateMessage(msgId, (msg) => ({
                  ...msg,
                  content: msg.content + (data.content ?? ''),
                }));
                break;

              // ── Stream complete ────────────────────────────────────────
              case 'done':
                updateMessage(msgId, (msg) => ({
                  ...msg,
                  // Use fullContent from done event as authoritative final content
                  content: data.fullContent ?? msg.content,
                  status: 'complete',
                }));
                setIsLoading(false);
                break;

              // ── Fatal error ────────────────────────────────────────────
              case 'error':
                updateMessage(msgId, (msg) => ({
                  ...msg,
                  content: data.message ?? 'An unknown error occurred.',
                  status: 'error',
                }));
                setIsLoading(false);
                break;

              // ── Iteration limit reached ────────────────────────────────
              case 'iteration_limit':
                updateMessage(msgId, (msg) => ({
                  ...msg,
                  content:
                    `⚠️ **Iteration limit reached** (${data.iterations} iterations).\n\n` +
                    (data.summary ?? '') +
                    (msg.content ? `\n\n---\n\n${msg.content}` : ''),
                  status: 'complete',
                }));
                setIsLoading(false);
                break;

              default:
                // Unknown event type — silently ignore
                break;
            }
          }
        }

        // If the reader closed without a `done` event, mark as complete anyway
        setMessages((prev) =>
          prev.map((msg) =>
            msg.id === streamingMsgId.current && msg.status === 'streaming'
              ? { ...msg, status: 'complete' }
              : msg
          )
        );
        setIsLoading(false);
      } catch (err) {
        console.error('[useChat] Stream error:', err);
        const msgId = streamingMsgId.current;
        if (msgId) {
          updateMessage(msgId, (msg) => ({
            ...msg,
            content: `❌ Connection error: ${err.message}`,
            status: 'error',
          }));
        }
        setIsLoading(false);
      }
    },
    [isLoading, sessionId, updateMessage]
  );

  /**
   * approveAction — Sends the user's approval/rejection to the backend
   * and clears the pendingApproval state.
   *
   * @param {string} requestId - The approval request ID from the SSE event
   * @param {boolean} approved - Whether the user approved or rejected
   */
  const approveAction = useCallback(async (requestId, approved) => {
    setPendingApproval(null); // Immediately clear UI

    try {
      await fetch('/api/approval', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ requestId, approved }),
      });
    } catch (err) {
      console.error('[useChat] Approval POST failed:', err);
    }
  }, []);

  return { messages, isLoading, pendingApproval, sendMessage, approveAction };
}
