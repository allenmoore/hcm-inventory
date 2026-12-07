// Read-only JSON feed of current inventory for one location (optionally with the locations under it).
// Callers authenticate with a feed key created by an admin on Manage → Feeds:
//   Authorization: Bearer hcm_feed_...      (or the header  X-Feed-Key: hcm_feed_...)
// Only a SHA-256 hash of each key is stored. Every request is checked, rate limited and recorded.
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const FEED_VERSION = 1;
const RATE_LIMIT_PER_MINUTE = 60;
const PHOTO_LINK_SECONDS = 3600;
const KEY_RE = /^hcm_feed_[A-Za-z0-9_-]{40,64}$/;

const STORAGE_LABELS: Record<string, string> = { dry: "Dry", cooler: "Cooler", freezer: "Freezer" };

const baseHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-feed-key, content-type",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Cache-Control": "no-store",
  "X-Content-Type-Options": "nosniff",
};

function json(body: unknown, status = 200, extra: Record<string, string> = {}) {
  return new Response(JSON.stringify(body, null, 2), {
    status,
    headers: { ...baseHeaders, "Content-Type": "application/json; charset=utf-8", ...extra },
  });
}

function problem(status: number, code: string, message: string, extra: Record<string, string> = {}) {
  return json({ error: { code, message } }, status, extra);
}

async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

const num = (v: unknown) => (v === null || v === undefined ? null : Number(v));

interface Loc {
  id: string;
  name: string;
  parent_id: string | null;
  is_primary: boolean;
  address_line1: string | null;
  address_line2: string | null;
  city: string | null;
  state: string | null;
  postal_code: string | null;
  country: string;
}

const regionNames = new Intl.DisplayNames(["en"], { type: "region" });

/** Structured address, plus mailing-style lines (country only when it isn't the US). Null when none is on file. */
function address(l: Loc) {
  const t = (s: string | null) => s?.trim() || null;
  if (!t(l.address_line1)) return null;
  const countryName = regionNames.of(l.country) ?? l.country;
  const cityState = [t(l.city), t(l.state)].filter(Boolean).join(", ");
  const last = [cityState, t(l.postal_code)].filter(Boolean).join(" ");
  return {
    line1: t(l.address_line1),
    line2: t(l.address_line2),
    city: t(l.city),
    state: t(l.state),
    postal_code: t(l.postal_code),
    country: l.country,
    country_name: countryName,
    lines: [t(l.address_line1), t(l.address_line2), last || null, l.country === "US" ? null : countryName].filter(Boolean),
  };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: baseHeaders });
  if (req.method !== "GET") return problem(405, "method_not_allowed", "Use GET.", { Allow: "GET, OPTIONS" });

  const auth = req.headers.get("Authorization") ?? "";
  const key = (req.headers.get("X-Feed-Key") ?? auth.replace(/^Bearer\s+/i, "")).trim();
  if (!key) {
    return problem(401, "missing_key", "Send your feed key in the Authorization header: Bearer hcm_feed_…", {
      "WWW-Authenticate": 'Bearer realm="hcm-inventory-feed"',
    });
  }
  if (!KEY_RE.test(key)) {
    return problem(401, "invalid_key", "This feed key isn't valid.", { "WWW-Authenticate": 'Bearer error="invalid_token"' });
  }

  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  try {
    const { data: authRows, error: authErr } = await db.rpc("feed_authorize", {
      p_key_hash: await sha256Hex(key),
      p_limit_per_minute: RATE_LIMIT_PER_MINUTE,
    });
    if (authErr) throw authErr;
    const feed = authRows?.[0];
    if (!feed || feed.status === "invalid") {
      return problem(401, "invalid_key", "This feed key isn't valid.", { "WWW-Authenticate": 'Bearer error="invalid_token"' });
    }
    if (feed.status === "revoked") {
      return problem(401, "revoked_key", "This feed key has been revoked.", { "WWW-Authenticate": 'Bearer error="invalid_token"' });
    }
    if (feed.status === "rate_limited") {
      return problem(429, "rate_limited", `Too many requests. The limit is ${RATE_LIMIT_PER_MINUTE} a minute per key.`, {
        "Retry-After": String(feed.retry_after ?? 60),
      });
    }

    // Locations: the feed's location, plus those under it if the feed includes them
    const { data: locData, error: locErr } = await db.from("locations").select("id, name, parent_id, is_primary, address_line1, address_line2, city, state, postal_code, country");
    if (locErr) throw locErr;
    const locs = (locData ?? []) as Loc[];
    const byId = new Map(locs.map((l) => [l.id, l]));
    const path = (id: string) => {
      const names: string[] = [];
      let cur = byId.get(id);
      const seen = new Set<string>();
      while (cur && !seen.has(cur.id)) {
        seen.add(cur.id);
        names.unshift(cur.name);
        cur = cur.parent_id ? byId.get(cur.parent_id) : undefined;
      }
      return names.join(" > ");
    };
    const scope: string[] = [feed.location_id];
    if (feed.include_sub_locations) {
      for (let i = 0; i < scope.length; i++) {
        for (const l of locs) if (l.parent_id === scope[i] && !scope.includes(l.id)) scope.push(l.id);
      }
    }
    const root = byId.get(feed.location_id);
    if (!root) return problem(404, "location_not_found", "This feed's location no longer exists.");

    const [itemsRes, unitsRes] = await Promise.all([
      db
        .from("items")
        .select("*, vendor:vendors(id, name, contact_name, phone, email, notes), item_tags(tag:tags(id, name))")
        .in("location_id", scope)
        .order("name"),
      db.from("units").select("code, label"),
    ]);
    if (itemsRes.error) throw itemsRes.error;
    if (unitsRes.error) throw unitsRes.error;
    const unitLabel = new Map((unitsRes.data ?? []).map((u) => [u.code as string, u.label as string]));
    // deno-lint-ignore no-explicit-any
    const items = (itemsRes.data ?? []) as any[];

    // Short-lived links to item photos (the photo bucket is private)
    const paths = items.map((i) => i.image_path).filter(Boolean) as string[];
    const photoUrl = new Map<string, string>();
    if (paths.length) {
      const { data: signed } = await db.storage.from("item-images").createSignedUrls(paths, PHOTO_LINK_SECONDS);
      for (const s of signed ?? []) if (s.path && s.signedUrl) photoUrl.set(s.path, s.signedUrl);
    }
    const generatedAt = new Date();
    const photoExpires = new Date(generatedAt.getTime() + PHOTO_LINK_SECONDS * 1000).toISOString();

    const location = (id: string) => {
      const l = byId.get(id);
      return l ? { id: l.id, name: l.name, path: path(l.id), parent_id: l.parent_id, address: address(l), is_primary: l.is_primary } : null;
    };

    const out = items.map((i) => ({
      id: i.id,
      name: i.name,
      barcode: i.barcode,
      location: location(i.location_id),
      quantity: num(i.quantity),
      unit: { code: i.unit, label: unitLabel.get(i.unit) ?? i.unit },
      unit_value: num(i.unit_value),
      total_value: num(i.total_value),
      currency: "USD",
      weight: num(i.weight),
      weight_unit: i.weight_unit,
      storage: { code: i.storage_code, label: STORAGE_LABELS[i.storage_code] ?? i.storage_code },
      received_from: i.vendor
        ? { id: i.vendor.id, name: i.vendor.name, contact_name: i.vendor.contact_name, phone: i.vendor.phone, email: i.vendor.email, notes: i.vendor.notes }
        : null,
      tags: (i.item_tags ?? []).map((t: { tag: { id: string; name: string } }) => t.tag).filter(Boolean)
        .sort((a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name)),
      notes: i.notes,
      photo: i.image_path && photoUrl.has(i.image_path) ? { url: photoUrl.get(i.image_path), expires_at: photoExpires } : null,
      created_at: i.created_at,
      updated_at: i.updated_at,
    }));

    const totalValue = Math.round(out.reduce((sum, i) => sum + (i.total_value ?? 0), 0) * 100) / 100;

    return json({
      feed: {
        version: FEED_VERSION,
        name: feed.feed_name,
        generated_at: generatedAt.toISOString(),
        location: location(root.id),
        includes_sub_locations: feed.include_sub_locations,
        locations: scope.map(location).filter(Boolean),
      },
      summary: {
        item_count: out.length,
        items_in_stock: out.filter((i) => (i.quantity ?? 0) > 0).length,
        total_value: totalValue,
        currency: "USD",
      },
      items: out,
    });
  } catch (e) {
    console.error("inventory-feed error", e instanceof Error ? e.message : e);
    return problem(500, "server_error", "Something went wrong. Try again shortly.");
  }
});
