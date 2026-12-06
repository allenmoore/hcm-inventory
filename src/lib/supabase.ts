import { createClient } from "@supabase/supabase-js";

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined;

if (!url || !key) {
  throw new Error("Missing VITE_SUPABASE_URL or VITE_SUPABASE_PUBLISHABLE_KEY. Copy .env.example to .env.");
}

// ---------------------------------------------------------------------------
// "View as" preview: while an admin previews the app as another user, every request that
// could change data is refused here, before it leaves the browser. Reads still go through.
// ---------------------------------------------------------------------------
let previewingAs: string | null = null;

/** Turn the read-only guard on (with the previewed user's name) or off (null). */
export function setPreviewReadOnly(name: string | null) {
  previewingAs = name;
}

function isAllowedWhilePreviewing(method: string, href: string): boolean {
  if (method === "GET" || method === "HEAD" || method === "OPTIONS") return true;
  const u = new URL(href);
  // Keep the admin's own session alive, and let them sign out
  if (u.pathname === "/auth/v1/token" && u.searchParams.get("grant_type") === "refresh_token") return true;
  if (u.pathname === "/auth/v1/logout") return true;
  // Photos are shown through short-lived signed links, which are requested with POST
  if (u.pathname.startsWith("/storage/v1/object/sign/")) return true;
  return false;
}

const guardedFetch: typeof fetch = (input, init) => {
  if (previewingAs) {
    const req = input instanceof Request ? input : null;
    const method = (init?.method ?? req?.method ?? "GET").toUpperCase();
    const href = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    if (!isAllowedWhilePreviewing(method, href)) {
      const message = `You're viewing the app as ${previewingAs}. Changes are turned off in preview.`;
      return Promise.resolve(
        new Response(JSON.stringify({ message, error: message, code: "preview" }), {
          status: 403,
          headers: { "Content-Type": "application/json" },
        }),
      );
    }
  }
  return fetch(input, init);
};

export const supabase = createClient(url, key, {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
  global: { fetch: guardedFetch },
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
