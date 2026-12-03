import { useState, useRef, useCallback } from 'react';
import { sliceForEdit, sliceForRetry } from '../utils/chatEdits.js';

function parseSseChunk(buffer) {
  const results = [];
  const messages = buffer.split(/\n\n+/);
  for (const message of messages) {
    if (!message.trim()) continue;
    let eventName = 'message';
    let dataStr = '';
    for (const line of message.split('\n')) {
      if (line.startsWith('event:')) eventName = line.slice(6).trim();
      else if (line.startsWith('data:')) dataStr = line.slice(5).trim();
    }
    if (!dataStr) continue;
    let parsed;
    try { parsed = JSON.parse(dataStr); }
    catch { parsed = { content: dataStr }; }
    results.push({ event: eventName, data: parsed });
  }
  return results;
}

export function useChat({ sessionId, onSessionCreated, onAutoTitle, approvalMode = 'manual', uiPrefs = null }) {
  const [messages, setMessages]           = useState([]);
  const [isLoading, setIsLoading]         = useState(false);
  const [pendingApproval, setPendingApproval] = useState(null);

  // True while GET /api/sessions/:id/messages is in flight. ChatWindow uses it
  // to hold a neutral pane instead of flashing the welcome screen between
  // sessions.
  const [isLoadingHistory, setIsLoadingHistory] = useState(false);

  // Latest list, for Retry / Edit callbacks: dependency-array-free so memoised
  // bubbles keep their identity while the stream re-renders the list.
  const messagesRef = useRef([]);
  messagesRef.current = messages;

  // Ref tracks the current streaming assistant message ID
  const streamingMsgId = useRef(null);

  // Ref tracks whether a stream is currently active — avoids stale-closure
  // issues with isLoading inside sendMessage's dependency array.
  const isLoadingRef = useRef(false);

  // Session ID created by the stream we are currently running. When App adopts
  // it (session_created → activeSessionId), ChatWindow must NOT reload history:
  // that would wipe the in-flight optimistic messages.
  const selfCreatedSessionRef = useRef(null);

  // Monotonic id for the newest history request. Switching sessions twice in
  // quick succession can land the first response last; comparing against this
  // stops a stale response from overwriting the session now on screen.
  const historyReqRef = useRef(0);

  // AbortController for the in-flight /api/chat stream (Stop button).
  const abortRef = useRef(null);

  // Set right before we abort so the catch block below can tell a user-initiated
  // stop apart from a genuine connection failure (no red error bubble on stop).
  const stoppedByUserRef = useRef(false);

  const setLoading = (v) => {
    isLoadingRef.current = v;
    setIsLoading(v);
  };

  const updateMessage = useCallback((id, updater) => {
    setMessages((prev) => prev.map((msg) => (msg.id === id ? updater(msg) : msg)));
  }, []);

  const loadHistory = useCallback(async (sid) => {
    if (!sid) {
      historyReqRef.current++;   // invalidate any in-flight request
      setMessages([]);
      setIsLoadingHistory(false);
      return;
    }
    // A stream is writing these messages right now — reloading would drop them.
    if (isLoadingRef.current) return;

    const reqId = ++historyReqRef.current;

    // Flag first, clear second: ChatWindow keys the welcome screen off
    // messages.length, so clearing before this flag is set would flash it.
    setIsLoadingHistory(true);
    setMessages([]);

    try {
      const r = await fetch(`/api/sessions/${sid}/messages`);
      const history = await r.json();
      if (reqId !== historyReqRef.current) return;   // superseded by a newer switch
      if (isLoadingRef.current) return;              // stream started while fetching
      if (!Array.isArray(history)) return;
      const mapped = history.map((m) => ({
        id: String(m.id ?? Math.random()),
        // DB row id — the truncate target for Retry / Edit on a reloaded session.
        dbId: m.id ?? null,
        role: m.role,
        content: m.content ?? '',
        images: Array.isArray(m.images) ? m.images : [],
        status: m.isError ? 'error' : 'complete',
        // The backend replays this turn's recorded timeline (thought blocks with
        // their frozen durations + tool steps with their results) in the very
        // shape the live SSE stream feeds `toolTrace`, so a reload draws the
        // same rail, dots, "Thought for Xs" and timestamp as the live stream.
        toolTrace: Array.isArray(m.steps) ? m.steps : [],
        diffs: Array.isArray(m.diffs) ? m.diffs : [],
        createdAt: m.created_at ?? null,
      }));
      setMessages(mapped);
    } catch (err) {
      console.error('[useChat] loadHistory error:', err);
    } finally {
      // Only the newest request owns the loading flag.
      if (reqId === historyReqRef.current) setIsLoadingHistory(false);
    }
  }, []);

  /**
   * True when `sid` was just created by the in-flight stream. Consumes the flag,
   * so the caller knows to keep the live messages instead of loading history.
   */
  const shouldSkipHistoryLoad = useCallback((sid) => {
    if (sid && selfCreatedSessionRef.current === sid) {
      selfCreatedSessionRef.current = null;
      return true;
    }
    return false;
  }, []);

  const sendMessage = useCallback(async (text, images = [], draftProjectPath = null) => {
    const trimmed = text.trim();
    // Use ref instead of state to avoid stale closure blocking second sends
    if ((!trimmed && images.length === 0) || isLoadingRef.current) return;

    const userId = crypto.randomUUID();
    setMessages((prev) => [
      ...prev,
      { id: userId, role: 'user', content: trimmed, images, status: 'complete', toolTrace: [], createdAt: Date.now() },
    ]);

    const assistantId = crypto.randomUUID();
    streamingMsgId.current = assistantId;
    setMessages((prev) => [
      ...prev,
      { id: assistantId, role: 'assistant', content: '', status: 'streaming', toolTrace: [], createdAt: Date.now() },
    ]);
    setLoading(true);
    stoppedByUserRef.current = false;

    const controller = new AbortController();
    abortRef.current = controller;

    // Always clear any stale approval state before starting a new stream
    setPendingApproval(null);

    try {
      const res = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          sessionId,
          message: trimmed,
          approvalMode,
          ...(uiPrefs ? { uiPrefs } : {}),
          // Echoed back by the stream with the DB row id of this message.
          clientMessageId: userId,
          ...(images.length > 0 ? { images } : {}),
          // Draft chat: the workspace picked before the first message.
          ...(!sessionId && draftProjectPath ? { projectPath: draftProjectPath } : {}),
        }),
      });

      if (!res.ok) throw new Error(`HTTP ${res.status}`);

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });

        const boundary = buffer.lastIndexOf('\n\n');
        if (boundary === -1) continue;
        const chunk = buffer.slice(0, boundary + 2);
        buffer = buffer.slice(boundary + 2);

        for (const { event, data } of parseSseChunk(chunk)) {
          const msgId = assistantId;
          switch (event) {
            case 'session_created':
              // Mark it as ours so the resulting sessionId change doesn't
              // trigger a history reload that would wipe this live stream.
              selfCreatedSessionRef.current = data.sessionId;
              if (onSessionCreated) onSessionCreated(data.sessionId);
              break;

            case 'session_renamed':
              // Backend auto-titled the session from the first user message.
              if (onAutoTitle) onAutoTitle(data.sessionId, data.title);
              break;

            case 'message_saved':
              // Row id of a just-persisted bubble: for the user message by its
              // client id, for the answer on the streaming bubble itself.
              if (data.role === 'user') {
                if (data.clientMessageId) {
                  updateMessage(data.clientMessageId, (msg) => ({ ...msg, dbId: data.messageId }));
                }
              } else {
                updateMessage(msgId, (msg) => ({ ...msg, dbId: data.messageId }));
              }
              break;

            case 'thinking':
              updateMessage(msgId, (msg) => ({
                ...msg,
                // `at` lets the timeline show how long the model thought before
                // the next step arrived.
                toolTrace: [...msg.toolTrace, { type: 'thinking', content: data.content, at: Date.now() }],
              }));
              break;

            case 'tool_call':
              updateMessage(msgId, (msg) => ({
                ...msg,
                toolTrace: [...msg.toolTrace, { type: 'tool_call', tool: data.tool, args: data.args, at: Date.now() }],
              }));
              break;

            case 'text':
            case 'delta': {
              // Assistant prose streamed before / between tool calls: kept in
              // toolTrace in order so it renders above the Write/Edit card it
              // introduces, matching what `getUiHistory` replays after a reload.
              const chunk = data.content ?? data.text ?? data.delta ?? '';
              if (!chunk) break;
              updateMessage(msgId, (msg) => {
                const trace = msg.toolTrace;
                const last = trace[trace.length - 1];
                return {
                  ...msg,
                  toolTrace: last?.type === 'text'
                    ? [...trace.slice(0, -1), { ...last, content: last.content + chunk }]
                    : [...trace, { type: 'text', content: chunk, at: Date.now() }],
                };
              });
              break;
            }

            case 'tool_result':
              updateMessage(msgId, (msg) => {
                const fileDiff = data.result?.diff;
                return {
                  ...msg,
                  toolTrace: [...msg.toolTrace, {
                    type: 'tool_result', tool: data.tool,
                    result: data.result, error: data.error,
                  }],
                  ...(fileDiff ? { diffs: [...(msg.diffs || []), fileDiff] } : {}),
                };
              });
              break;

            case 'approval_required':
              // Always fully replace pendingApproval — never accumulate stale ones
              setPendingApproval({
                requestId  : data.requestId,
                action     : data.action,
                description: data.description,
                args       : data.args ?? null,
              });
              break;

            case 'token':
              updateMessage(msgId, (msg) => ({
                ...msg,
                content: msg.content + (data.content ?? ''),
              }));
              break;

            case 'done':
              updateMessage(msgId, (msg) => ({
                ...msg,
                content: data.fullContent ?? msg.content,
                status : 'complete',
              }));
              setPendingApproval(null); // ensure cleared on completion
              setLoading(false);
              break;

            case 'error':
              updateMessage(msgId, (msg) => ({
                ...msg,
                content: data.message ?? 'Unknown error.',
                status : 'error',
              }));
              setPendingApproval(null);
              setLoading(false);
              break;

            case 'iteration_limit':
              updateMessage(msgId, (msg) => ({
                ...msg,
                content: `⚠️ Batas iterasi tercapai (${data.iterations}x).\n\n${data.summary ?? ''}`,
                status : 'complete',
              }));
              setPendingApproval(null);
              setLoading(false);
              break;

            default:
              break;
          }
        }
      }

      // Stream closed without explicit done event
      setMessages((prev) =>
        prev.map((msg) =>
          msg.id === streamingMsgId.current && msg.status === 'streaming'
            ? { ...msg, status: 'complete' }
            : msg
        )
      );
      setPendingApproval(null);
      setLoading(false);

    } catch (err) {
      // A user-initiated stop is not an error: keep whatever already streamed
      // and mark the bubble complete instead of showing a red failure message.
      if (stoppedByUserRef.current || err.name === 'AbortError') {
        if (streamingMsgId.current) {
          updateMessage(streamingMsgId.current, (msg) => ({
            ...msg,
            status: 'complete',
          }));
        }
        console.log('[useChat] Generation stopped by user.');
      } else {
        console.error('[useChat] stream error:', err);
        if (streamingMsgId.current) {
          updateMessage(streamingMsgId.current, (msg) => ({
            ...msg,
            content: `Koneksi error: ${err.message}`,
            status : 'error',
          }));
        }
      }
      setPendingApproval(null);
      setLoading(false);
    } finally {
      abortRef.current = null;
    }
  // sessionId, onSessionCreated and onAutoTitle are the only external deps that
  // matter; isLoading is intentionally read via ref to avoid stale closures.
  }, [sessionId, onSessionCreated, onAutoTitle, updateMessage, approvalMode, uiPrefs]);

  /** Stop the running stream (Stop button). Safe to call when idle. */
  const stopGeneration = useCallback(() => {
    if (!abortRef.current) return;
    stoppedByUserRef.current = true;
    abortRef.current.abort();
  }, []);

  /**
   * Delete a message and everything after it from MySQL. Best-effort: the DB
   * may be unreachable, and the local list is trimmed either way.
   */
  const truncateFrom = useCallback(async (sid, dbId) => {
    if (!sid || !dbId) return false;
    try {
      const r = await fetch(`/api/sessions/${sid}/messages/from/${dbId}`, { method: 'DELETE' });
      if (!r.ok) {
        console.warn('[useChat] truncate failed:', r.status);
        return false;
      }
      return true;
    } catch (err) {
      console.warn('[useChat] truncate error:', err.message);
      return false;
    }
  }, []);

  /**
   * Send an edited user message. The old turn is truncated FIRST: the resent
   * message is inserted with a fresh row id, so truncating afterwards would
   * delete the message we just sent.
   */
  const editMessage = useCallback(async (messageId, text) => {
    if (isLoadingRef.current) return;
    const edited = String(text ?? '').trim();
    const { list, target } = sliceForEdit(messagesRef.current, messageId);
    if (!target || !edited) return;

    await truncateFrom(sessionId, target.dbId);
    setMessages(list);
    await sendMessage(edited, target.images || []);
  }, [sessionId, sendMessage, truncateFrom]);

  /**
   * Re-run the turn behind an assistant message (failed / rate-limited answer)
   * with the provider and model selected right now.
   */
  const retryMessage = useCallback(async (messageId) => {
    if (isLoadingRef.current) return;
    const { list, prompt } = sliceForRetry(messagesRef.current, messageId);
    if (!prompt) return;

    await truncateFrom(sessionId, prompt.dbId);
    setMessages(list);
    await sendMessage(prompt.content || '', prompt.images || []);
  }, [sessionId, sendMessage, truncateFrom]);

  const approveAction = useCallback(async (requestId, approved) => {
    // Clear modal immediately so UI is responsive
    setPendingApproval(null);

    try {
      const res = await fetch('/api/approval', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ requestId, approved }),
      });
      if (!res.ok) {
        console.error('[useChat] approval POST failed:', res.status);
      }
    } catch (err) {
      console.error('[useChat] approval error:', err);
    }
    // NOTE: do NOT setLoading(false) here — the SSE stream is still running
    // and will send more events (tool_result, then possibly another approval_required).
    // The stream's own done/error/iteration_limit events manage isLoading.
  }, []);

  return {
    messages, isLoading, isLoadingHistory, pendingApproval,
    sendMessage, stopGeneration, approveAction, loadHistory, shouldSkipHistoryLoad, setMessages,
    editMessage, retryMessage,
  };
}
