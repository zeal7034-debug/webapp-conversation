import { getVerifiedLineUserId } from "../line/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Payload = {
  question?: unknown;
  person_info?: unknown;
  cards?: unknown;
  reading_text?: unknown;
};

function nonEmpty(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

export async function POST(request: Request): Promise<Response> {
  const lineUserId = getVerifiedLineUserId(request);
  if (!lineUserId) {
    return Response.json({ error: "LINE login is required." }, { status: 401 });
  }

  const supabaseUrl = process.env.SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!supabaseUrl || !serviceRoleKey) {
    return Response.json({ error: "Supabase integration is not configured." }, { status: 503 });
  }

  let payload: Payload;
  try {
    payload = (await request.json()) as Payload;
  } catch {
    return Response.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const { question, person_info, cards, reading_text } = payload;
  if (
    !nonEmpty(question) ||
    typeof person_info !== "string" ||
    cards === undefined ||
    cards === null ||
    !nonEmpty(reading_text)
  ) {
    return Response.json(
      { error: "question, person_info, cards and reading_text are required." },
      { status: 400 },
    );
  }

  const baseUrl = supabaseUrl.replace(/\/$/, "");
  const headers = {
    apikey: serviceRoleKey,
    Authorization: `Bearer ${serviceRoleKey}`,
    "Content-Type": "application/json",
  };

  try {
    const customerResponse = await fetch(
      `${baseUrl}/rest/v1/customers?on_conflict=line_user_id`,
      {
        method: "POST",
        headers: { ...headers, Prefer: "resolution=merge-duplicates,return=representation" },
        body: JSON.stringify({ line_user_id: lineUserId }),
        cache: "no-store",
      },
    );
    if (!customerResponse.ok) {
      return Response.json({ error: "Could not resolve LINE customer." }, { status: 502 });
    }

    const customers = (await customerResponse.json()) as Array<{ id: string }>;
    const customerId = customers[0]?.id;
    if (!customerId) {
      return Response.json({ error: "Customer record was not returned." }, { status: 502 });
    }

    // Keep this record out of the completed-reading flow until the card payload
    // is confirmed to come from the authoritative Dify output.
    const readingResponse = await fetch(`${baseUrl}/rest/v1/free_readings`, {
      method: "POST",
      headers: { ...headers, Prefer: "return=representation" },
      body: JSON.stringify({
        customer_id: customerId,
        question,
        person_info,
        cards,
        reading_text,
        status: "pending_validation",
      }),
      cache: "no-store",
    });
    if (!readingResponse.ok) {
      return Response.json({ error: "Could not save free reading." }, { status: 502 });
    }

    const readings = (await readingResponse.json()) as Array<{ id: string }>;
    return Response.json(
      { success: true, status: "pending_validation", free_reading_id: readings[0]?.id },
      { status: 201 },
    );
  } catch {
    return Response.json({ error: "Supabase request failed." }, { status: 502 });
  }
}
