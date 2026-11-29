import { getSupabase } from "./supabase";

/**
 * Supabase Auth signs in by email; the login form keeps asking for a username.
 * `admin` → `admin@<NEXT_PUBLIC_ADMIN_EMAIL_DOMAIN>`; a value with `@` is used as-is.
 */
const EMAIL_DOMAIN =
  process.env.NEXT_PUBLIC_ADMIN_EMAIL_DOMAIN?.trim() || "wwm-guild.local";

export function usernameToEmail(username: string): string {
  const trimmed = username.trim();
  return trimmed.includes("@") ? trimmed : `${trimmed}@${EMAIL_DOMAIN}`;
}

function emailToUsername(email: string | undefined): string | null {
  if (!email) return null;
  return email.endsWith(`@${EMAIL_DOMAIN}`)
    ? email.slice(0, -(EMAIL_DOMAIN.length + 1))
    : email;
}

/** Logged in AND on the wwm_guild_admins allowlist. */
export async function isAdminSession(): Promise<boolean> {
  const supabase = getSupabase();
  const { data } = await supabase.auth.getSession();
  if (!data.session) return false;
  const { data: ok, error } = await supabase.rpc("wwm_guild_is_admin");
  return !error && ok === true;
}

export async function currentUsername(): Promise<string | null> {
  const { data } = await getSupabase().auth.getSession();
  return emailToUsername(data.session?.user.email);
}

export async function signInAdmin(
  username: string,
  password: string,
): Promise<void> {
  const supabase = getSupabase();
  const { error } = await supabase.auth.signInWithPassword({
    email: usernameToEmail(username),
    password,
  });
  if (error) throw new Error("用户名或密码错误");
  if (!(await isAdminSession())) {
    await supabase.auth.signOut();
    throw new Error("用户名或密码错误");
  }
}

export async function signOutAdmin(): Promise<void> {
  await getSupabase().auth.signOut();
}
