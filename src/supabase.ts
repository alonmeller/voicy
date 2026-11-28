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
