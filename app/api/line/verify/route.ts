import { createLineSessionCookie } from "../session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type LineVerifyResponse = {
  sub?: string;
  name?: string;
  error?: string;
  error_description?: string;
};

export async function POST(request: Request): Promise<Response> {
  const channelId = process.env.LINE_LOGIN_CHANNEL_ID;
  const supabaseUrl = process.env.SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const sessionSecret = process.env.LINE_SESSION_SECRET;

  if (!channelId || !supabaseUrl || !serviceRoleKey || !sessionSecret) {
    return Response.json({ error: "LINE login integration is not configured." }, { status: 503 });
  }

  let body: { idToken?: unknown };
  try {
    body = (await request.json()) as { idToken?: unknown };
  } catch {
    return Response.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  if (typeof body.idToken !== "string" || body.idToken.length < 20 || body.idToken.length > 10000) {
    return Response.json({ error: "A valid LINE ID token is required." }, { status: 400 });
  }

  try {
    const form = new URLSearchParams({
      id_token: body.idToken,
      client_id: channelId,
    });
    const verifyResponse = await fetch("https://api.line.me/oauth2/v2.1/verify", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: form,
      cache: "no-store",
    });

    if (!verifyResponse.ok) {
      return Response.json({ error: "LINE ID token verification failed." }, { status: 401 });
    }

    const verified = (await verifyResponse.json()) as LineVerifyResponse;
    if (typeof verified.sub !== "string" || !verified.sub) {
      return Response.json({ error: "LINE user ID was not returned." }, { status: 401 });
    }

    const baseUrl = supabaseUrl.replace(/\/$/, "");
    const customerResponse = await fetch(
      `${baseUrl}/rest/v1/customers?on_conflict=line_user_id`,
      {
        method: "POST",
        headers: {
          apikey: serviceRoleKey,
          Authorization: `Bearer ${serviceRoleKey}`,
          "Content-Type": "application/json",
          Prefer: "resolution=merge-duplicates,return=minimal",
        },
        body: JSON.stringify({
          line_user_id: verified.sub,
          ...(typeof verified.name === "string" ? { display_name: verified.name } : {}),
        }),
        cache: "no-store",
      },
    );

    if (!customerResponse.ok) {
      return Response.json({ error: "Could not save verified LINE customer." }, { status: 502 });
    }

    const response = Response.json({ success: true }, { status: 200 });
    response.headers.append("Set-Cookie", createLineSessionCookie(verified.sub, sessionSecret));
    response.headers.set("Cache-Control", "no-store");
    return response;
  } catch {
    return Response.json({ error: "LINE login verification request failed." }, { status: 502 });
  }
}
