import { createClient } from "@supabase/supabase-js";
import type { Database } from "./types";

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const key = (import.meta.env.VITE_SUPABASE_ANON_KEY || import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY) as string | undefined;

/** False until the project is connected to a Supabase project (see README). */
export const configured = !!(url && key);

export const supabase = createClient<Database>(url || "https://not-configured.supabase.co", key || "missing", {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
});

/** Google sign-in shows only after it is enabled in Supabase (VITE_GOOGLE_AUTH=1). */
export const googleEnabled = import.meta.env.VITE_GOOGLE_AUTH === "1";

/** Private bucket for voice messages. Files are read through short-lived signed links. */
export const DM_BUCKET = "dm";

/**
 * Turns stored voice-message paths into signed links that work for one hour.
 * Older messages saved a full public address; those are left as they are.
 */
export async function signDmAudio<T extends { audio_url: string | null }>(rows: T[]): Promise<T[]> {
  const paths = [...new Set(rows.map((r) => r.audio_url).filter((u): u is string => !!u && !/^https?:\/\//.test(u)))];
  if (!paths.length) return rows;
  const { data } = await supabase.storage.from(DM_BUCKET).createSignedUrls(paths, 3600);
  const links = new Map<string, string>();
  for (const d of data ?? []) if (d.path && d.signedUrl) links.set(d.path, d.signedUrl);
  return rows.map((r) => (r.audio_url && links.has(r.audio_url) ? { ...r, audio_url: links.get(r.audio_url)! } : r));
}
