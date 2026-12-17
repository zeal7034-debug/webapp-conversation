import { flushSseBuffer, parseSseChunk, type ParsedSseFrame } from "./sse-parser";

/**
 * Creates a byte-for-byte pass-through stream while parsing a private copy
 * of Dify's SSE frames for server-side inspection.
 *
 * The observer is intentionally optional. Callers must allowlist fields and
 * must never log or persist complete Dify events, prompts, or node payloads.
 */
export function inspectDifyStream(
  source: ReadableStream<Uint8Array>,
  onFrame?: (frame: ParsedSseFrame, payload: Record<string, unknown> | null) => void,
): ReadableStream<Uint8Array> {
  const reader = source.getReader();
  const decoder = new TextDecoder("utf-8");
  let textBuffer = "";

  const inspect = (frame: ParsedSseFrame) => {
    if (!frame.data || !onFrame)
      return;

    let payload: Record<string, unknown> | null = null;
    try {
      const parsed: unknown = JSON.parse(frame.data);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed))
        payload = parsed as Record<string, unknown>;
    }
    catch {
      // Non-JSON frames are forwarded unchanged and are not inspected.
    }

    // Only deliver known Dify lifecycle events to the observer.
    const eventName = typeof payload?.event === "string" ? payload.event : frame.event;
    if (
      eventName === "message_end"
      || eventName === "workflow_finished"
      || eventName === "node_finished"
    ) {
      onFrame({ ...frame, event: eventName }, payload);
    }
  };

  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      try {
        const result = await reader.read();
        if (result.done) {
          textBuffer += decoder.decode();
          const finalFrame = flushSseBuffer(textBuffer);
          if (finalFrame)
            inspect(finalFrame);
          controller.close();
          return;
        }

        // Parse a decoded copy; enqueue the original bytes untouched.
        const decoded = decoder.decode(result.value, { stream: true });
        const parsed = parseSseChunk(textBuffer, decoded);
        textBuffer = parsed.remainder;
        parsed.frames.forEach(inspect);
        controller.enqueue(result.value);
      }
      catch (error) {
        controller.error(error);
      }
    },
    async cancel(reason) {
      await reader.cancel(reason);
    },
  });
}
