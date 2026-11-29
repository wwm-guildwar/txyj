import { json } from "@/lib/api/http";
import {
  currentUsername,
  isAdminSession,
  signInAdmin,
  signOutAdmin,
} from "@/lib/auth";

export async function login(request: Request) {
  const body = (await request.json().catch(() => ({}))) as {
    username?: string;
    password?: string;
  };
  try {
    await signInAdmin(String(body.username ?? ""), String(body.password ?? ""));
    return json({ ok: true, username: await currentUsername() });
  } catch (e) {
    return json(
      { error: e instanceof Error ? e.message : "登录失败" },
      { status: 401 },
    );
  }
}

export async function logout() {
  await signOutAdmin();
  return json({ ok: true });
}

export async function session() {
  const authenticated = await isAdminSession();
  return json({
    adminRequired: true,
    authenticated,
    username: authenticated ? await currentUsername() : null,
  });
}
