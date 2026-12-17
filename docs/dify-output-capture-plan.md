# Dify output capture plan for Sera

Branch: `sera-supabase-integration`

## Official Dify stream behavior checked on 2026-12-17

The Dify streaming API documentation distinguishes app modes:

- Chatflow streams user-facing `message` events and completes at `workflow_finished` (normally after `message_end`).
- Workflow returns structured values in `workflow_finished.data.outputs`.
- Chatbot / Text Generator / Agent-style chat apps complete at `message_end`.
- Chatflow can have a direct-answer path (for example, moderation or annotation) that returns `message` and `message_end` without a workflow run.
- Workflow output variables are explicitly configured through Output nodes. The output variable name becomes the JSON key in the API response.
- Output nodes are Workflow-only; Chatflows use Answer nodes.

References:
- Dify streaming response guide: https://docs.dify.ai/en/api-reference/guides/streaming
- Dify Output node guide: https://docs.dify.ai/en/use-dify/nodes/output

## What this means for the current repository

The current web client uses the Dify chat-messages endpoint and already parses:
- `message` / `agent_message` text chunks
- `message_end`
- `workflow_finished`
- `node_finished`

The current callbacks only update UI state and trace display. They do not persist structured outputs.

Because the application is called through the chat-messages endpoint, the likely integration path is a Chatflow-style stream, not the standalone Workflow run endpoint. However, the actual Dify app mode and actual emitted event payloads for the live free-reading app have not yet been inspected. Do not assume the current app exposes the five card values as top-level `workflow_finished.data.outputs`.

## Safe capture strategy

1. Preserve the current user-visible SSE stream exactly; do not change Dify prompts, nodes, or the deployed free-reading app.
2. Capture server-side SSE events in the Next.js proxy, rather than trusting a browser POST containing arbitrary card data.
3. Record only a small allowlisted set of event metadata and output keys after observing a real test event. Do not persist every node's full `inputs`, `process_data`, or `outputs`, because those may contain private prompts, internal reasoning, or unrelated user data.
4. Identify the exact node(s) that produce the five card values. Persist only the five structured card values from the authoritative output, plus the original question, person information, and final user-facing answer.
5. Use the signed HttpOnly LINE session on the server to determine the customer. Never accept a client-supplied `line_user_id`.
6. Create a `free_readings` row as completed only if the verified customer, question, person information, all five card values, and final reading text are present. Otherwise do not create a completed record.
7. Keep the current `pending_validation` endpoint from being treated as production-complete until its schema and source validation are finalized.
8. Test on the integration branch with a test LINE account and test Dify app, then review logs and database rows before any deployment approval.

## Important compatibility note

The repository's SSE parser currently assumes each JSON `data:` event fits into a single newline-delimited record. Robust SSE parsing should buffer complete events separated by blank lines and support multi-line `data:` fields before adding server-side interception. This is a separate proxy correctness concern and should be handled without changing the user-visible response stream.


## Additional findings from the current API contract review

### Important distinction: node outputs vs final app outputs

The official streaming guide documents that Chatflow streams normally complete at `workflow_finished`, after `message_end`. The final `workflow_finished.data.outputs` contract is explicitly documented for Workflow runs; it must not be assumed to contain Chatflow node values. Chatflow's internal node values may appear in `node_finished.data.outputs`, but this is a separate event payload and may include sensitive internal values.

For this project, if card values are exposed only in a `node_finished` event, the implementation must:
- identify the exact node by a verified node ID/type and inspect only its documented output fields;
- never persist or log the complete event, `inputs`, `process_data`, or all outputs;
- allowlist the exact card keys only after a real, controlled test has established their names and structure;
- avoid exposing internal node data to the browser.

### SSE parser correctness

The existing browser parser in `service/base.ts` splits the incoming buffer on newline and attempts to parse each `data:` line immediately. It can receive partial JSON split across network chunks and currently treats a parse failure as an empty data callback. It also does not explicitly handle blank-line-delimited multi-line SSE frames or bare `event: ping` frames.

The current server route `app/api/chat-messages/route.ts` simply returns the SDK response stream. Before server-side event inspection is added, implement a standards-aware SSE frame parser that:
- buffers until a blank-line frame separator;
- supports CRLF and LF;
- joins multiple `data:` lines with newline;
- ignores comment lines and ping frames without data;
- flushes a final complete frame at EOF;
- forwards the original bytes unchanged to the browser while separately parsing a copy for server-side allowlisted extraction.

Do not replace or alter the current browser parser as part of this first server-side work unless a separate compatibility test proves it is necessary.

### App metadata and message history APIs

The Dify Service API provides app-parameter metadata to identify user-defined input variable names, and conversation message history to inspect the saved user/assistant messages. These can help verify question/person input names and final answer text, but message history does not by itself prove the structured five-card values.

The official Dify API references to consult:
- Streaming contract: https://docs.dify.ai/en/api-reference/guides/streaming
- Chatflow API: https://docs.dify.ai/en/api-reference/guides/chatflow
- Workflow API: https://docs.dify.ai/en/api-reference/guides/workflow
- Output node: https://docs.dify.ai/en/use-dify/nodes/output

### Security correction for the current integration endpoint

`app/api/free-readings/route.ts` is currently protected by the signed LINE session, but it accepts `cards` and `reading_text` from the browser. It only writes `pending_validation`, which prevents these client-submitted values from being treated as completed readings. Keep it that way for now. Do not change its status to completed or call it from the browser as the authoritative capture path. The final persistence operation must be server-side, after parsing and validating the Dify response stream.
