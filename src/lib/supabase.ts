import { createClient, type SupabaseClient } from "@supabase/supabase-js";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim() ?? "";
const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim() ?? "";

export const DOCS_TABLE = "wwm_guild_docs";
export const ROSTERS_TABLE = "wwm_guild_rosters";
export const GLOSSARY_BUCKET = "wwm-guild-glossary";

export type DocId = "store" | "occupations" | "glossary";

let client: SupabaseClient | null = null;

export function getSupabase(): SupabaseClient {
  if (!url || !key) {
    throw new Error(
      "Supabase 未配置：请设置 NEXT_PUBLIC_SUPABASE_URL 和 NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY",
    );
  }
  client ??= createClient(url, key);
  return client;
}
