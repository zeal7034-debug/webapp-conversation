# Sera integration implementation notes

Branch: `sera-supabase-integration`

## Verified current chat behavior

- `app/api/chat-messages/route.ts` forwards the request to Dify using `client.createChatMessage(...)` and returns the upstream response stream. It does not currently persist chat data.
- `app/components/index.tsx` accumulates the assistant's streamed text in `responseItem.content`.
- The same component handles `onMessageEnd`, which receives the Dify message ID and metadata. This is the normal message completion path for Chatflow-style responses.
- The component also has `onWorkflowFinished` and `onNodeFinished` callbacks. They are used to update the UI's workflow status/tracing only.
- `onWorkflowFinished.data.outputs` and `onNodeFinished.data.outputs` are typed as available by `service/base.ts`, but their presence depends on the Dify app mode and actual response events. They cannot be assumed to exist for the currently deployed free-reading app.
- The current UI's completed assistant text is available as `responseItem.content`; structured card data is not yet proven to be available in the completion event.

## Safety constraints

- Do not change the production `main` branch or deploy from this integration branch without separate approval.
- Do not change the existing Dify free-reading configuration.
- Do not send Supabase service-role credentials to the browser.
- Do not save an answer as a completed free reading unless its associated question, person information, cards, and verified LINE customer identity are available.
- Do not infer the five card values by parsing the reader-facing prose. The system should persist structured card data from an authoritative Dify output/input source.

## Next implementation steps

1. Confirm the Dify free-reading app mode and identify the exact structured input/output names for question, person information, five cards, and final reading text.
2. Establish a server-verifiable browser session after LIFF ID-token verification; the browser must not be trusted to submit an arbitrary LINE user ID.
3. Extend the server-side Dify stream proxy to capture the final assistant response and any supported structured outputs without changing the user-visible stream.
4. Persist a free-reading record only after the required fields and verified LINE identity are present. If card data is unavailable, fail closed and do not create a misleading partial completed record.
5. Add automated tests for missing identity, invalid/missing fields, Dify errors, and successful persistence before considering deployment.

## Important current limitation

The existing `free_readings` persistence endpoint accepts `line_user_id` in its JSON body behind a server secret. It is suitable only for trusted server-to-server use; it must never be called directly by browser code. The LIFF verification endpoint currently stores the verified customer, but does not yet establish a server-verifiable session for subsequent chat requests.
