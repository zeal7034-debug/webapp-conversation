import type { NextRequest } from 'next/server'
import { client, getInfo } from '@/app/api/utils/common'
import { inspectDifyStream } from '@/app/api/utils/dify-stream-inspector'

export async function POST(request: NextRequest) {
  const body = await request.json()
  const {
    inputs,
    query,
    files,
    conversation_id: conversationId,
    response_mode: responseMode,
  } = body
  const { user } = getInfo(request)
  const res = await client.createChatMessage(inputs, query, user, responseMode, conversationId, files)

  // Inspect a private copy of Dify's SSE events while forwarding the original
  // bytes unchanged. Log only structural node metadata; never log user content,
  // prompts, inputs, process_data, or outputs.
  const stream = res.data as ReadableStream<Uint8Array>
  if (stream && typeof stream.getReader === 'function') {
    const inspected = inspectDifyStream(stream, (frame, payload) => {
      if (frame.event !== 'node_finished')
        return

      const data = payload?.data
      if (!data || typeof data !== 'object' || Array.isArray(data))
        return

      const node = data as Record<string, unknown>
      const outputs = node.outputs
      const outputKeys = outputs && typeof outputs === 'object' && !Array.isArray(outputs)
        ? Object.keys(outputs as Record<string, unknown>).sort()
        : []

      console.info('[Dify node finished]', {
        node_id: typeof node.node_id === 'string' ? node.node_id : undefined,
        node_type: typeof node.node_type === 'string' ? node.node_type : undefined,
        status: typeof node.status === 'string' ? node.status : undefined,
        output_keys: outputKeys,
      })
    })
    return new Response(inspected)
  }

  return new Response(res.data as any)
}
