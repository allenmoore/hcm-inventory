import { createClient } from "@supabase/supabase-js";

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined;

if (!url || !key) {
  throw new Error("Missing VITE_SUPABASE_URL or VITE_SUPABASE_PUBLISHABLE_KEY. Copy .env.example to .env.");
}

export const supabase = createClient(url, key, {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
});

export const IMAGE_BUCKET = "item-images";

/** Turn a Supabase/Postgres error into a sentence for the user. */
export function errorMessage(e: unknown): string {
  if (!e) return "Something went wrong";
  if (typeof e === "string") return e;
  const err = e as { message?: string; code?: string };
  if (err.code === "23505") return "That name is already in use";
  if (err.code === "42501") return "You don't have permission to do that";
  if (err.code === "23503") return "This is still in use and can't be removed";
  return err.message ?? "Something went wrong";
}
