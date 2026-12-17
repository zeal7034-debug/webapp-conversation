/**
 * Incremental Server-Sent Events parser for Dify's streaming API.
 *
 * This helper is intentionally not wired into the chat route yet. It provides
 * standards-aware frame parsing for a later server-side, allowlisted inspector.
 * Callers must not log or persist complete Dify event payloads.
 */

export type ParsedSseFrame = {
  event?: string;
  data?: string;
  id?: string;
  retry?: number;
};

export type SseParseResult = {
  frames: ParsedSseFrame[];
  remainder: string;
};

function parseFrame(rawFrame: string): ParsedSseFrame | null {
  const frame: ParsedSseFrame = {};
  const dataLines: string[] = [];

  for (const line of rawFrame.split(/\r?\n/)) {
    if (!line || line.startsWith(":"))
      continue;

    const colon = line.indexOf(":");
    const field = colon === -1 ? line : line.slice(0, colon);
    let value = colon === -1 ? "" : line.slice(colon + 1);
    if (value.startsWith(" "))
      value = value.slice(1);

    if (field === "event")
      frame.event = value;
    else if (field === "data")
      dataLines.push(value);
    else if (field === "id" && !value.includes("\0"))
      frame.id = value;
    else if (field === "retry" && /^\d+$/.test(value))
      frame.retry = Number(value);
  }

  if (dataLines.length)
    frame.data = dataLines.join("\n");

  if (frame.event === "ping" && frame.data === undefined)
    return null;

  return Object.keys(frame).length ? frame : null;
}

export function parseSseChunk(buffer: string, chunk: string): SseParseResult {
  const combined = buffer + chunk;
  const hasTrailingCr = combined.endsWith("\r");
  const processable = hasTrailingCr ? combined.slice(0, -1) : combined;
  const normalized = processable.replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  const parts = normalized.split("\n\n");
  const remainder = (parts.pop() ?? "") + (hasTrailingCr ? "\r" : "");
  const frames = parts
    .map(parseFrame)
    .filter((frame): frame is ParsedSseFrame => frame !== null);

  return { frames, remainder };
}

export function flushSseBuffer(buffer: string): ParsedSseFrame | null {
  if (!buffer.trim())
    return null;
  return parseFrame(buffer.replace(/\r\n/g, "\n").replace(/\r/g, "\n"));
}
