import { json } from "@/lib/api/http";
import { isAdminSession } from "@/lib/auth";

/** Returns a 401 response when the visitor is not a logged-in admin. */
export async function requireAdmin(): Promise<Response | null> {
  if (await isAdminSession()) return null;
  return json({ error: "需要管理员登录" }, { status: 401 });
}
