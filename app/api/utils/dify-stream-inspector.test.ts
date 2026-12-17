import assert from "node:assert/strict";
import test from "node:test";
import { inspectDifyStream } from "./dify-stream-inspector";

function byteStream(chunks: string[]): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  return new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks)
        controller.enqueue(encoder.encode(chunk));
      controller.close();
    },
  });
}

async function readAll(stream: ReadableStream<Uint8Array>): Promise<Uint8Array> {
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  while (true) {
    const result = await reader.read();
    if (result.done)
      break;
    chunks.push(result.value);
  }
  const size = chunks.reduce((total, chunk) => total + chunk.length, 0);
  const output = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    output.set(chunk, offset);
    offset += chunk.length;
  }
  return output;
}

test("forwards original Dify SSE bytes unchanged", async () => {
  const input = [
    'event: message\ndata: {"event":"message","answer":"hello"}\n\n',
    'event: message_end\ndata: {"event":"message_end","id":"m-1"}\n\n',
  ];
  const output = await readAll(inspectDifyStream(byteStream(input)));
  assert.equal(new TextDecoder().decode(output), input.join(""));
});

test("observes only lifecycle events and leaves stream unchanged", async () => {
  const observed: string[] = [];
  const input = [
    'event: message\ndata: {"event":"message","answer":"hello"}\n\n',
    'event: node_finished\ndata: {"event":"node_finished","data":{"node_id":"n1"}}\n\n',
    'event: message_end\ndata: {"event":"message_end","id":"m-1"}\n\n',
  ];
  const output = await readAll(inspectDifyStream(byteStream(input), (frame) => {
    observed.push(frame.event ?? "");
  }));
  assert.deepEqual(observed, ["node_finished", "message_end"]);
  assert.equal(new TextDecoder().decode(output), input.join(""));
});

test("handles UTF-8 characters split across byte chunks", async () => {
  const bytes = new TextEncoder().encode('event: message_end\ndata: {"answer":"月"}\n\n');
  const splitAt = bytes.findIndex((byte, index) => index > 0 && (byte & 0xc0) === 0x80);
  const source = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(bytes.slice(0, splitAt + 1));
      controller.enqueue(bytes.slice(splitAt + 1));
      controller.close();
    },
  });
  const output = await readAll(inspectDifyStream(source));
  assert.deepEqual(output, bytes);
});
