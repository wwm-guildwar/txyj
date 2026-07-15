import { createHmac, timingSafeEqual } from "crypto";
import { cookies } from "next/headers";

const SESSION_COOKIE = "wwm_admin_session";
const SESSION_MAX_AGE_SEC = 7 * 24 * 60 * 60;

function sessionSecret(): string {
  return (
    process.env.ADMIN_SESSION_SECRET?.trim() ||
    process.env.ADMIN_PASSWORD?.trim() ||
    ""
  );
}

export function isAdminAuthEnabled(): boolean {
  return Boolean(process.env.ADMIN_PASSWORD?.trim());
}

export function adminUsername(): string {
  return process.env.ADMIN_USERNAME?.trim() || "admin";
}

function safeEqual(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  if (left.length !== right.length) return false;
  return timingSafeEqual(left, right);
}

export function verifyAdminCredentials(
  username: string,
  password: string,
): boolean {
  if (!isAdminAuthEnabled()) return false;
  const expectedUser = adminUsername();
  const expectedPass = process.env.ADMIN_PASSWORD!.trim();
  return (
    safeEqual(username.trim(), expectedUser) &&
    safeEqual(password, expectedPass)
  );
}

function signPayload(payload: string): string {
  return createHmac("sha256", sessionSecret()).update(payload).digest("base64url");
}

export function createSessionToken(): string {
  const payload = Buffer.from(
    JSON.stringify({
      role: "admin",
      user: adminUsername(),
      exp: Date.now() + SESSION_MAX_AGE_SEC * 1000,
    }),
  ).toString("base64url");
  return `${payload}.${signPayload(payload)}`;
}

export function verifySessionToken(token: string | undefined): boolean {
  if (!token || !isAdminAuthEnabled()) return false;
  const dot = token.lastIndexOf(".");
  if (dot <= 0) return false;
  const payload = token.slice(0, dot);
  const sig = token.slice(dot + 1);
  const expected = signPayload(payload);
  try {
    if (
      sig.length !== expected.length ||
      !timingSafeEqual(Buffer.from(sig), Buffer.from(expected))
    ) {
      return false;
    }
    const data = JSON.parse(
      Buffer.from(payload, "base64url").toString("utf8"),
    ) as { role?: string; exp?: number };
    return data.role === "admin" && typeof data.exp === "number" && data.exp > Date.now();
  } catch {
    return false;
  }
}

export async function isAdminSession(): Promise<boolean> {
  if (!isAdminAuthEnabled()) return true;
  const jar = await cookies();
  return verifySessionToken(jar.get(SESSION_COOKIE)?.value);
}

export function sessionCookieOptions() {
  const basePath = process.env.BASE_PATH?.trim() || "";
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax" as const,
    maxAge: SESSION_MAX_AGE_SEC,
    path: basePath || "/",
  };
}

export function sessionCookieName(): string {
  return SESSION_COOKIE;
}
