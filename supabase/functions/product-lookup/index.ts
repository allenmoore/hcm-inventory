// Look up a retail barcode in Open Food Facts and its sister databases
// (Open Products Facts, Open Beauty Facts, Open Pet Food Facts).
//
//   GET ?barcode=0123456789012          -> { found, product }
//   GET ?barcode=0123456789012&image=1  -> the product photo (bytes)
//
// Signed-in, active users only. Results are cached in public.product_lookups
// (30 days for products found, 1 day for misses) to go easy on the free service.
// Data: Open Food Facts contributors, ODbL. Photos: CC BY-SA.
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
};

const USER_AGENT = "HCM-Inventory/1.0 (hcm-inventory.netlify.app)";
const FOUND_TTL_MS = 30 * 24 * 3600 * 1000;
const MISS_TTL_MS = 24 * 3600 * 1000;
const MAX_IMAGE_BYTES = 6 * 1024 * 1024;

const SOURCES = [
  { id: "off", name: "Open Food Facts", host: "world.openfoodfacts.org", site: "openfoodfacts.org" },
  { id: "opf", name: "Open Products Facts", host: "world.openproductsfacts.org", site: "openproductsfacts.org" },
  { id: "obf", name: "Open Beauty Facts", host: "world.openbeautyfacts.org", site: "openbeautyfacts.org" },
  { id: "opff", name: "Open Pet Food Facts", host: "world.openpetfoodfacts.org", site: "openpetfoodfacts.org" },
] as const;
type Source = (typeof SOURCES)[number];

const FIELDS = [
  "code", "product_name", "product_name_en", "generic_name", "brands", "quantity",
  "product_quantity", "product_quantity_unit", "image_front_url", "image_url", "categories",
].join(",");

interface Product {
  barcode: string;
  name: string;
  brand: string | null;
  quantity_text: string | null;
  weight: number | null;
  weight_unit: "oz" | "lb" | "g" | "kg" | null;
  categories: string[];
  has_image: boolean;
  source: string;
  source_name: string;
  url: string;
}

interface Cached {
  product: Product;
  image_url: string | null;
}

function json(body: unknown, status = 200, extra: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json", ...extra },
  });
}

const clean = (s: unknown) => (typeof s === "string" ? s.replace(/\s+/g, " ").trim() : "");

/** Weight per package from text like "7.25 oz (206 g)", "1 lb", "500 g". Volumes (fl oz, ml, l) are ignored. */
export function parseWeight(text: string, qty?: unknown, qtyUnit?: unknown): { weight: number; unit: Product["weight_unit"] } | null {
  const t = text.replace(/fl(?:uid)?\.?\s*(?:oz|ounces?)\b/gi, " volume ");
  const m = /(\d+(?:[.,]\d+)?)\s*(oz|ounces?|lbs?|pounds?|kg|kilograms?|g|grams?)\b/i.exec(t);
  if (m) {
    const value = Number(m[1].replace(",", "."));
    const u = m[2].toLowerCase();
    const unit = u.startsWith("o") ? "oz" : u.startsWith("l") || u.startsWith("p") ? "lb" : u.startsWith("k") ? "kg" : "g";
    if (value > 0) return { weight: value, unit };
  }
  const n = Number(qty);
  if (n > 0 && String(qtyUnit).toLowerCase() === "g") return { weight: n, unit: "g" };
  return null;
}

function normalize(code: string, src: Source, p: Record<string, unknown>): Cached | null {
  const baseName = clean(p.product_name) || clean(p.product_name_en) || clean(p.generic_name);
  const brand = clean(p.brands).split(",")[0]?.trim() || null;
  if (!baseName && !brand) return null;
  const name = brand && baseName && !baseName.toLowerCase().includes(brand.toLowerCase())
    ? `${brand} ${baseName}`
    : baseName || brand!;
  const quantityText = clean(p.quantity) || null;
  const w = parseWeight(quantityText ?? "", p.product_quantity, p.product_quantity_unit);
  const imageUrl = clean(p.image_front_url) || clean(p.image_url) || null;
  return {
    product: {
      barcode: code,
      name: name.slice(0, 200),
      brand,
      quantity_text: quantityText,
      weight: w?.weight ?? null,
      weight_unit: w?.unit ?? null,
      categories: clean(p.categories).split(",").map((c) => c.trim()).filter((c) => c && !c.includes(":")).slice(0, 5),
      has_image: Boolean(imageUrl && isAllowedImage(imageUrl)),
      source: src.id,
      source_name: src.name,
      url: `https://${src.host}/product/${code}`,
    },
    image_url: imageUrl,
  };
}

function isAllowedImage(u: string): boolean {
  try {
    const url = new URL(u);
    return url.protocol === "https:" && SOURCES.some((s) => url.hostname === `images.${s.site}` || url.hostname === `static.${s.site}`);
  } catch {
    return false;
  }
}

async function querySource(code: string, src: Source): Promise<Cached | null> {
  const res = await fetch(`https://${src.host}/api/v2/product/${code}.json?fields=${FIELDS}`, {
    headers: { "User-Agent": USER_AGENT, Accept: "application/json" },
    signal: AbortSignal.timeout(7000),
  });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`${src.name} returned ${res.status}`);
  const body = await res.json();
  if (body?.status !== 1 || !body.product) return null;
  return normalize(code, src, body.product);
}

/** Open Food Facts first; if it doesn't know the product, ask the other three at once. */
async function lookupRemote(code: string): Promise<{ hit: Cached | null; failed: boolean }> {
  let failed = false;
  try {
    const hit = await querySource(code, SOURCES[0]);
    if (hit) return { hit, failed };
  } catch {
    failed = true;
  }
  const rest = await Promise.allSettled(SOURCES.slice(1).map((s) => querySource(code, s)));
  for (const r of rest) {
    if (r.status === "fulfilled" && r.value) return { hit: r.value, failed: false };
    if (r.status === "rejected") failed = true;
  }
  return { hit: null, failed };
}

async function fetchImage(u: string): Promise<Response | null> {
  // Ask for the full-size photo first; fall back to the size the database gave us
  const candidates = [u.replace(/\.(\d{2,4})\.jpg$/, ".full.jpg"), u].filter((v, i, a) => a.indexOf(v) === i);
  for (const c of candidates) {
    const res = await fetch(c, { headers: { "User-Agent": USER_AGENT }, signal: AbortSignal.timeout(10000) }).catch(() => null);
    if (!res || !res.ok) continue;
    const type = res.headers.get("content-type") ?? "";
    if (!/^image\/(jpeg|png|webp)/.test(type)) continue;
    const bytes = new Uint8Array(await res.arrayBuffer());
    if (bytes.byteLength > MAX_IMAGE_BYTES) continue;
    return new Response(bytes, {
      headers: { ...corsHeaders, "Content-Type": type, "Cache-Control": "private, max-age=3600" },
    });
  }
  return null;
}

/** A claim from the caller's token (already checked by getUser). "aal" is "aal2" once two-factor is done. */
function tokenClaim(jwt: string, name: string): unknown {
  try {
    const p = jwt.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
    return JSON.parse(atob(p + "=".repeat((4 - (p.length % 4)) % 4)))[name];
  } catch {
    return undefined;
  }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "GET") return json({ error: "Method not allowed" }, 405);

  const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const jwt = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
  const { data: userData, error: userErr } = await admin.auth.getUser(jwt);
  if (userErr || !userData.user) return json({ error: "Not signed in" }, 401);
  if (tokenClaim(jwt, "aal") !== "aal2") return json({ error: "Finish two-factor sign-in first" }, 401);
  const { data: me } = await admin.from("profiles").select("active").eq("id", userData.user.id).single();
  if (!me?.active) return json({ error: "Your account is turned off" }, 403);

  const params = new URL(req.url).searchParams;
  const code = (params.get("barcode") ?? "").trim();
  if (!/^[0-9]{8,14}$/.test(code)) {
    return json({ error: "Product lookup works with retail barcodes of 8 to 14 digits." }, 400);
  }

  // Cache first
  const { data: row } = await admin.from("product_lookups").select("found, data, fetched_at").eq("barcode", code).maybeSingle();
  let cached: Cached | null = null;
  let fresh = false;
  if (row) {
    const age = Date.now() - new Date(row.fetched_at).getTime();
    fresh = age < (row.found ? FOUND_TTL_MS : MISS_TTL_MS);
    cached = row.found ? (row.data as Cached) : null;
  }

  if (!fresh) {
    const { hit, failed } = await lookupRemote(code);
    if (hit || !failed) {
      cached = hit;
      await admin.from("product_lookups").upsert({
        barcode: code,
        found: Boolean(hit),
        source: hit?.product.source ?? null,
        data: hit,
        fetched_at: new Date().toISOString(),
      });
    } else if (!row) {
      return json({ error: "The product database didn't answer. Try again in a minute." }, 502);
    }
    // If the service is down but we have an old answer, use it
  }

  if (params.get("image") === "1") {
    if (!cached?.image_url || !isAllowedImage(cached.image_url)) return json({ error: "No photo for this product" }, 404);
    return (await fetchImage(cached.image_url)) ?? json({ error: "Couldn't download the product photo" }, 502);
  }

  return json({ found: Boolean(cached), product: cached?.product ?? null });
});
