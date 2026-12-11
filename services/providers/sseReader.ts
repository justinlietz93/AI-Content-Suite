/**
 * Minimal Server-Sent Events reader shared by streaming adapters.
 *
 * Purpose: read a `fetch` response body, split it into SSE events, and hand each `data:` payload
 * to a callback. Handles CRLF line endings, multi-line `data:` fields, and the OpenAI-style
 * `[DONE]` sentinel.
 *
 * External dependencies: WHATWG Streams (`ReadableStream`, `TextDecoder`).
 * Fallback semantics: a payload that the callback cannot parse is logged by the callback; the
 * reader keeps consuming the stream.
 * Timeout strategy: none here; cancellation is driven by the `AbortSignal` passed to `fetch`,
 * which rejects the pending `read()`.
 */

/**
 * Consumes an SSE body until it ends or a `[DONE]` sentinel arrives.
 *
 * @param body - Response body stream from `fetch`.
 * @param onData - Invoked with each event's concatenated `data:` payload (already trimmed).
 * @returns Resolves when the stream finishes.
 * @throws Propagates read errors, including `AbortError` when the request is cancelled.
 * @remarks Side effects: cancels the reader after `[DONE]` so the connection is released.
 */
export const readSseStream = async (
  body: ReadableStream<Uint8Array>,
  onData: (payload: string) => void,
): Promise<void> => {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let sawDone = false;

  const handleEvent = (eventChunk: string) => {
    const dataLines: string[] = [];
    for (const rawLine of eventChunk.split('\n')) {
      const line = rawLine.replace(/\r$/, '');
      if (line.startsWith('data:')) {
        dataLines.push(line.slice(5).replace(/^ /, ''));
      }
    }
    const payload = dataLines.join('\n').trim();
    if (!payload) {
      return;
    }
    if (payload === '[DONE]') {
      sawDone = true;
      return;
    }
    onData(payload);
  };

  const drain = (flush: boolean) => {
    buffer = buffer.replace(/\r\n/g, '\n');
    let boundary = buffer.indexOf('\n\n');
    while (boundary !== -1) {
      handleEvent(buffer.slice(0, boundary));
      buffer = buffer.slice(boundary + 2);
      boundary = buffer.indexOf('\n\n');
    }
    if (flush && buffer.trim()) {
      handleEvent(buffer);
      buffer = '';
    }
  };

  while (!sawDone) {
    const { value, done } = await reader.read();
    buffer += decoder.decode(value ?? new Uint8Array(), { stream: !done });
    drain(done);
    if (done) {
      return;
    }
  }

  try {
    await reader.cancel();
  } catch (error) {
    console.warn('SSE reader cancel failed after [DONE]; connection will close on its own.', error);
  }
};
