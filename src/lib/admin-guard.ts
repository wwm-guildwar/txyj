import { NextResponse } from "next/server";
import { isAdminAuthEnabled, isAdminSession } from "@/lib/auth";

/** Returns a 401 response when admin auth is required but the session is missing. */
export async function requireAdmin(): Promise<NextResponse | null> {
  if (!isAdminAuthEnabled()) return null;
  if (await isAdminSession()) return null;
  return NextResponse.json({ error: "需要管理员登录" }, { status: 401 });
}
