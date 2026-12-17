import { timingSafeEqual } from "node:crypto";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type FreeReadingPayload = {
  line_user_id?: unknown;
  question?: unknown;
  person_info?: unknown;
  cards?: unknown;
  reading_text?: unknown;
};

function authorized(request: Request, secret: string): boolean {
  const supplied = request.headers.get("authorization") ?? "";
  const expected = `Bearer ${secret}`;
  const a = Buffer.from(supplied);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

export async function POST(request: Request): Promise<Response> {
  const supabaseUrl = process.env.SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const integrationSecret = process.env.SUPABASE_INTEGRATION_SECRET;

  if (!supabaseUrl || !serviceRoleKey || !integrationSecret) {
    return Response.json({ error: "Supabase integration is not configured." }, { status: 503 });
  }
  if (!authorized(request, integrationSecret)) {
    return Response.json({ error: "Unauthorized." }, { status: 401 });
  }

  let payload: FreeReadingPayload;
  try {
    payload = (await request.json()) as FreeReadingPayload;
  } catch {
    return Response.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const { line_user_id, question, person_info, cards, reading_text } = payload;
  if (
    !isNonEmptyString(line_user_id) ||
    !isNonEmptyString(question) ||
    !isNonEmptyString(reading_text) ||
    typeof person_info !== "string" ||
    cards === undefined ||
    cards === null
  ) {
    return Response.json(
      { error: "line_user_id, question, person_info, cards and reading_text are required." },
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
        body: JSON.stringify({ line_user_id }),
        cache: "no-store",
      },
    );
    if (!customerResponse.ok) {
      return Response.json({ error: "Could not save customer." }, { status: 502 });
    }

    const customers = (await customerResponse.json()) as Array<{ id: string }>;
    const customerId = customers[0]?.id;
    if (!customerId) {
      return Response.json({ error: "Customer record was not returned." }, { status: 502 });
    }

    const readingResponse = await fetch(`${baseUrl}/rest/v1/free_readings`, {
      method: "POST",
      headers: { ...headers, Prefer: "return=representation" },
      body: JSON.stringify({
        customer_id: customerId,
        question,
        person_info,
        cards,
        reading_text,
        status: "completed",
      }),
      cache: "no-store",
    });
    if (!readingResponse.ok) {
      return Response.json(
        { error: "Customer saved, but free reading could not be saved." },
        { status: 502 },
      );
    }

    const readings = (await readingResponse.json()) as Array<{ id: string }>;
    return Response.json(
      { success: true, customer_id: customerId, free_reading_id: readings[0]?.id },
      { status: 201 },
    );
  } catch {
    return Response.json({ error: "Supabase request failed." }, { status: 502 });
  }
}
