import { createHmac, timingSafeEqual } from "node:crypto";

const COOKIE_NAME = "sera_line_session";
const SESSION_SECONDS = 60 * 60 * 24 * 30;

type SessionPayload = {
  lineUserId: string;
  exp: number;
};

function signature(value: string, secret: string): string {
  return createHmac("sha256", secret).update(value).digest("base64url");
}

export function createLineSessionCookie(lineUserId: string, secret: string): string {
  const payload: SessionPayload = {
    lineUserId,
    exp: Math.floor(Date.now() / 1000) + SESSION_SECONDS,
  };
  const encoded = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const value = `${encoded}.${signature(encoded, secret)}`;
  const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
  return `${COOKIE_NAME}=${value}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${SESSION_SECONDS}${secure}`;
}

export function getVerifiedLineUserId(request: Request): string | null {
  const secret = process.env.LINE_SESSION_SECRET;
  if (!secret) return null;

  const cookieHeader = request.headers.get("cookie") ?? "";
  const entry = cookieHeader.split(";").map(part => part.trim()).find(part => part.startsWith(`${COOKIE_NAME}=`));
  if (!entry) return null;

  const value = entry.slice(COOKIE_NAME.length + 1);
  const separator = value.lastIndexOf(".");
  if (separator <= 0) return null;

  const encoded = value.slice(0, separator);
  const received = Buffer.from(value.slice(separator + 1));
  const expected = Buffer.from(signature(encoded, secret));
  if (received.length !== expected.length || !timingSafeEqual(received, expected)) return null;

  try {
    const payload = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8")) as SessionPayload;
    if (typeof payload.lineUserId !== "string" || !payload.lineUserId) return null;
    if (typeof payload.exp !== "number" || payload.exp <= Math.floor(Date.now() / 1000)) return null;
    return payload.lineUserId;
  } catch {
    return null;
  }
}
