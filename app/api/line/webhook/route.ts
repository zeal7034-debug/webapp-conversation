import { createHmac, timingSafeEqual } from "node:crypto";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type LineWebhookEvent = {
  type?: unknown;
  source?: { userId?: unknown };
  [key: string]: unknown;
};

function isValidSignature(body: string, signature: string, secret: string): boolean {
  const digest = createHmac("sha256", secret).update(body).digest("base64");
  const expected = Buffer.from(digest);
  const received = Buffer.from(signature);
  return expected.length === received.length && timingSafeEqual(expected, received);
}

export async function POST(request: Request): Promise<Response> {
  const channelSecret = process.env.LINE_CHANNEL_SECRET;
  const supabaseUrl = process.env.SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!channelSecret || !supabaseUrl || !serviceRoleKey) {
    return Response.json({ error: "LINE webhook is not configured." }, { status: 503 });
  }

  const rawBody = await request.text();
  const signature = request.headers.get("x-line-signature") ?? "";
  if (!signature || !isValidSignature(rawBody, signature, channelSecret)) {
    return Response.json({ error: "Invalid LINE signature." }, { status: 401 });
  }

  let payload: { events?: LineWebhookEvent[] };
  try {
    payload = JSON.parse(rawBody) as { events?: LineWebhookEvent[] };
  } catch {
    return Response.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  if (!Array.isArray(payload.events)) {
    return Response.json({ error: "Webhook events are missing." }, { status: 400 });
  }

  const baseUrl = supabaseUrl.replace(/\/$/, "");
  const headers = {
    apikey: serviceRoleKey,
    Authorization: `Bearer ${serviceRoleKey}`,
    "Content-Type": "application/json",
    Prefer: "return=minimal",
  };

  try {
    for (const event of payload.events) {
      const lineUserId =
        typeof event.source?.userId === "string" ? event.source.userId : null;
      const eventType = typeof event.type === "string" ? event.type : "unknown";

      if (lineUserId) {
        const customerResponse = await fetch(
          `${baseUrl}/rest/v1/customers?on_conflict=line_user_id`,
          {
            method: "POST",
            headers: {
              ...headers,
              Prefer: "resolution=merge-duplicates,return=minimal",
            },
            body: JSON.stringify({ line_user_id: lineUserId }),
            cache: "no-store",
          },
        );
        if (!customerResponse.ok) {
          return Response.json({ error: "Could not save LINE customer." }, { status: 502 });
        }
      }

      const eventResponse = await fetch(`${baseUrl}/rest/v1/line_events`, {
        method: "POST",
        headers,
        body: JSON.stringify({
          line_user_id: lineUserId,
          event_type: eventType,
          payload: event,
          status: "received",
        }),
        cache: "no-store",
      });
      if (!eventResponse.ok) {
        return Response.json({ error: "Could not save LINE event." }, { status: 502 });
      }
    }

    return new Response(null, { status: 200 });
  } catch {
    return Response.json({ error: "LINE webhook processing failed." }, { status: 502 });
  }
}
