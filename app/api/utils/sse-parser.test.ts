import { describe, expect, it } from "vitest";
import { flushSseBuffer, parseSseChunk } from "./sse-parser";

describe("Dify SSE frame parser", () => {
  it("buffers partial JSON until the frame separator arrives", () => {
    const first = parseSseChunk("", 'event: message\ndata: {"event":"message","answer":"hel');
    expect(first.frames).toHaveLength(0);

    const second = parseSseChunk(first.remainder, 'lo"}\n\n');
    expect(second.frames).toEqual([
      { event: "message", data: '{"event":"message","answer":"hello"}' },
    ]);
    expect(second.remainder).toBe("");
  });

  it("joins multiple data lines and accepts CRLF", () => {
    const result = parseSseChunk("", "event: custom\r\ndata: line one\r\ndata: line two\r\n\r\n");
    expect(result.frames).toEqual([
      { event: "custom", data: "line one\nline two" },
    ]);
  });

  it("does not split a CRLF delimiter across network chunks", () => {
    const first = parseSseChunk("", "event: message\ndata: {\\"event\\":\\"message\\"}\r");
    expect(first.frames).toHaveLength(0);
    expect(first.remainder).toBe("event: message\ndata: {\\"event\\":\\"message\\"}\r");

    const second = parseSseChunk(first.remainder, "\n\nevent: message_end\ndata: {\\"event\\":\\"message_end\\"}\n\n");
    expect(second.frames).toEqual([
      { event: "message", data: "{\\"event\\":\\"message\\"}" },
      { event: "message_end", data: "{\\"event\\":\\"message_end\\"}" },
    ]);
    expect(second.remainder).toBe("");
  });

  it("ignores comment and ping-only frames", () => {
    const result = parseSseChunk("", ": keepalive\n\nevent: ping\n\n");
    expect(result.frames).toHaveLength(0);
  });

  it("parses id and numeric retry fields", () => {
    const result = parseSseChunk("", "id: 42\nretry: 1500\ndata: ok\n\n");
    expect(result.frames).toEqual([{ id: "42", retry: 1500, data: "ok" }]);
  });

  it("flushes a final frame without a trailing blank line", () => {
    expect(flushSseBuffer('event: message_end\ndata: {"event":"message_end"}'))
      .toEqual({ event: "message_end", data: '{"event":"message_end"}' });
  });
});
