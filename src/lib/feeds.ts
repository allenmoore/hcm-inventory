/** Where feeds are served from. */
export const FEED_URL = `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/inventory-feed`;

export interface FeedKey {
  id: string;
  name: string;
  location_id: string;
  include_sub_locations: boolean;
  key_hint: string;
  created_at: string;
  last_used_at: string | null;
  revoked_at: string | null;
}

/** A new random feed key (256 bits) and the SHA-256 hash that's stored in its place. */
export async function generateFeedKey(): Promise<{ key: string; hash: string; hint: string }> {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  const b64url = btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  const key = `hcm_feed_${b64url}`;
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(key));
  const hash = [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
  return { key, hash, hint: key.slice(-4) };
}
