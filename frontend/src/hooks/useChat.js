import { useState, useRef, useCallback } from 'react';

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

export function useChat({ sessionId, onSessionCreated }) {
  const [messages, setMessages]           = useState([]);
  const [isLoading, setIsLoading]         = useState(false);
  const [pendingApproval, setPendingApproval] = useState(null);

  // Ref tracks the current streaming assistant message ID
  const streamingMsgId = useRef(null);

  // Ref tracks whether a stream is currently active — avoids stale-closure
  // issues with isLoading inside sendMessage's dependency array.
  const isLoadingRef = useRef(false);

  const setLoading = (v) => {
    isLoadingRef.current = v;
    setIsLoading(v);
  };

  const updateMessage = useCallback((id, updater) => {
    setMessages((prev) => prev.map((msg) => (msg.id === id ? updater(msg) : msg)));
  }, []);

  const loadHistory = useCallback(async (sid) => {
    if (!sid) return;
    try {
      const r = await fetch(`/api/sessions/${sid}/messages`);
      const history = await r.json();
      const mapped = history
        .filter((m) => m.role === 'user' || m.role === 'assistant')
        .map((m) => ({
          id: String(m.id ?? Math.random()),
          role: m.role,
          content: m.content,
          images: Array.isArray(m.images) ? m.images : [],
          status: 'complete',
          toolTrace: [],
        }));
      setMessages(mapped);
    } catch (err) {
      console.error('[useChat] loadHistory error:', err);
    }
  }, []);

  const sendMessage = useCallback(async (text, images = []) => {
    const trimmed = text.trim();
    // Use ref instead of state to avoid stale closure blocking second sends
    if ((!trimmed && images.length === 0) || isLoadingRef.current) return;

    const userId = crypto.randomUUID();
    setMessages((prev) => [
      ...prev,
      { id: userId, role: 'user', content: trimmed, images, status: 'complete', toolTrace: [] },
    ]);

    const assistantId = crypto.randomUUID();
    streamingMsgId.current = assistantId;
    setMessages((prev) => [
      ...prev,
      { id: assistantId, role: 'assistant', content: '', status: 'streaming', toolTrace: [] },
    ]);
    setLoading(true);

    // Always clear any stale approval state before starting a new stream
    setPendingApproval(null);

    try {
      const res = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sessionId,
          message: trimmed,
          ...(images.length > 0 ? { images } : {}),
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
              if (onSessionCreated) onSessionCreated(data.sessionId);
              break;

            case 'thinking':
              updateMessage(msgId, (msg) => ({
                ...msg,
                toolTrace: [...msg.toolTrace, { type: 'thinking', content: data.content }],
              }));
              break;

            case 'tool_call':
              updateMessage(msgId, (msg) => ({
                ...msg,
                toolTrace: [...msg.toolTrace, { type: 'tool_call', tool: data.tool, args: data.args }],
              }));
              break;

            case 'tool_result':
              updateMessage(msgId, (msg) => ({
                ...msg,
                toolTrace: [...msg.toolTrace, {
                  type: 'tool_result', tool: data.tool,
                  result: data.result, error: data.error,
                }],
              }));
              break;

            case 'approval_required':
              // Always fully replace pendingApproval — never accumulate stale ones
              setPendingApproval({
                requestId  : data.requestId,
                action     : data.action,
                description: data.description,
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
      console.error('[useChat] stream error:', err);
      if (streamingMsgId.current) {
        updateMessage(streamingMsgId.current, (msg) => ({
          ...msg,
          content: `Koneksi error: ${err.message}`,
          status : 'error',
        }));
      }
      setPendingApproval(null);
      setLoading(false);
    }
  // sessionId and onSessionCreated are the only external deps that matter;
  // isLoading is intentionally read via ref to avoid stale closures.
  }, [sessionId, onSessionCreated, updateMessage]);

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
    messages, isLoading, pendingApproval,
    sendMessage, approveAction, loadHistory, setMessages,
  };
}
