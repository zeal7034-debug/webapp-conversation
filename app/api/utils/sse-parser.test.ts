import assert from "node:assert/strict";
import test from "node:test";
import { flushSseBuffer, parseSseChunk } from "./sse-parser";

test("buffers partial JSON until the frame separator arrives", () => {
  const first = parseSseChunk("", 'event: message\ndata: {"event":"message","answer":"hel');
  assert.equal(first.frames.length, 0);

  const second = parseSseChunk(first.remainder, 'lo"}\n\n');
  assert.deepEqual(second.frames, [
    { event: "message", data: '{"event":"message","answer":"hello"}' },
  ]);
  assert.equal(second.remainder, "");
});

test("joins multiple data lines and accepts CRLF", () => {
  const result = parseSseChunk("", "event: custom\r\ndata: line one\r\ndata: line two\r\n\r\n");
  assert.deepEqual(result.frames, [
    { event: "custom", data: "line one\nline two" },
  ]);
});

test("does not split a CRLF delimiter across network chunks", () => {
  const first = parseSseChunk("", 'event: message\ndata: {"event":"message"}\r');
  assert.equal(first.frames.length, 0);
  assert.equal(first.remainder, 'event: message\ndata: {"event":"message"}\r');

  const second = parseSseChunk(first.remainder, '\n\nevent: message_end\ndata: {"event":"message_end"}\n\n');
  assert.deepEqual(second.frames, [
    { event: "message", data: '{"event":"message"}' },
    { event: "message_end", data: '{"event":"message_end"}' },
  ]);
  assert.equal(second.remainder, "");
});

test("ignores comment and ping-only frames", () => {
  const result = parseSseChunk("", ": keepalive\n\nevent: ping\n\n");
  assert.equal(result.frames.length, 0);
});

test("parses id and numeric retry fields", () => {
  const result = parseSseChunk("", "id: 42\nretry: 1500\ndata: ok\n\n");
  assert.deepEqual(result.frames, [{ id: "42", retry: 1500, data: "ok" }]);
});

test("flushes a final frame without a trailing blank line", () => {
  assert.deepEqual(
    flushSseBuffer('event: message_end\ndata: {"event":"message_end"}'),
    { event: "message_end", data: '{"event":"message_end"}' },
  );
});

// CI trigger: run the isolated SSE parser test suite on this branch.
