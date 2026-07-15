import { NextResponse } from "next/server";
import {
  createSessionToken,
  isAdminAuthEnabled,
  sessionCookieName,
  sessionCookieOptions,
  verifyAdminCredentials,
} from "@/lib/auth";

export async function POST(request: Request) {
  if (!isAdminAuthEnabled()) {
    return NextResponse.json(
      { error: "未配置管理员密码（ADMIN_PASSWORD）" },
      { status: 503 },
    );
  }

  const body = (await request.json()) as {
    username?: string;
    password?: string;
  };

  const username = String(body.username ?? "").trim();
  const password = String(body.password ?? "");

  if (!verifyAdminCredentials(username, password)) {
    return NextResponse.json({ error: "用户名或密码错误" }, { status: 401 });
  }

  const response = NextResponse.json({ ok: true });
  response.cookies.set(
    sessionCookieName(),
    createSessionToken(),
    sessionCookieOptions(),
  );
  return response;
}
