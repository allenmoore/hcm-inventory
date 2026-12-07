import { supabase } from "./supabase";

/**
 * GET one of our Supabase edge functions as the signed-in user. GET only, so it also works
 * during a read-only "View as" preview.
 */
export async function getFunction(name: string, params: Record<string, string>): Promise<Response> {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new Error("You're signed out. Sign in again.");
  return fetch(`${import.meta.env.VITE_SUPABASE_URL}/functions/v1/${name}?${new URLSearchParams(params)}`, {
    headers: { Authorization: `Bearer ${token}`, apikey: import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string },
  });
}

/** The function's { error } message, or a fallback. */
export async function functionError(res: Response, fallback: string): Promise<Error> {
  const body = await res.json().catch(() => null);
  return new Error(body?.error ?? fallback);
}
