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
