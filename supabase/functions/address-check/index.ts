// Check a US location address against the US Census Bureau geocoder (free, no key) and
// return its standardized form. Admins only, since only admins edit locations.
//
//   GET ?line1=11142 NC 55 E&city=Dunn&state=NC&postal_code=28334
//   -> { status: "match", suggestion: { address_line1, city, state, postal_code }, matched_address, same }
//   -> { status: "no_match" }
//
// The Census database confirms a street and house-number range exist; it doesn't confirm mail
// delivery to the building, and it ignores address line 2 (suite, unit).
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
};

const CENSUS = "https://geocoding.geo.census.gov/geocoder/locations/address";

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });
}

const DIRECTIONS = new Set(["N", "S", "E", "W", "NE", "NW", "SE", "SW"]);
const STATES = new Set(
  "AL AK AZ AR CA CO CT DE DC FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY".split(" "),
);
// Route designators that stay in capitals, e.g. "NC 55", "US 301", "SR 1002"
const ROUTE_CODES = new Set([...STATES, "US", "SR", "CR", "FM", "RR", "I"]);

const title = (w: string) => w.toLowerCase().replace(/(^|[-'])([a-z])/g, (_, p, c) => p + c.toUpperCase());

/** Census returns capitals ("11142 NC 55 E", "DUNN"); make it read like a normal address. */
function tidy(text: string, isStreet: boolean): string {
  return text
    .split(/\s+/)
    .filter(Boolean)
    .map((w, i, all) => {
      if (/^\d+(ST|ND|RD|TH)$/i.test(w)) return w.toLowerCase(); // 1ST -> 1st
      if (/\d/.test(w)) return w.toUpperCase(); // 11142, 55A
      if (!isStreet) return title(w);
      if (DIRECTIONS.has(w.toUpperCase())) return w.toUpperCase();
      // A route code right before a route number: "NC 55", "US 301"
      if (ROUTE_CODES.has(w.toUpperCase()) && /^\d/.test(all[i + 1] ?? "")) return w.toUpperCase();
      return title(w);
    })
    .join(" ");
}

const norm = (s: string) => s.toUpperCase().replace(/[.,#]/g, "").replace(/\s+/g, " ").trim();

interface Match {
  matchedAddress: string;
  addressComponents: { city?: string; state?: string; zip?: string };
}

async function census(params: Record<string, string>): Promise<Match[]> {
  const qs = new URLSearchParams({ ...params, benchmark: "Public_AR_Current", format: "json" });
  const res = await fetch(`${CENSUS}?${qs}`, { signal: AbortSignal.timeout(10000) });
  if (!res.ok) throw new Error(`Census geocoder returned ${res.status}`);
  const body = await res.json();
  return (body?.result?.addressMatches ?? []) as Match[];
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
  const { data: me } = await admin.from("profiles").select("role, active").eq("id", userData.user.id).single();
  if (!me?.active || me.role !== "admin") return json({ error: "Admins only" }, 403);

  const p = new URL(req.url).searchParams;
  const line1 = (p.get("line1") ?? "").trim().slice(0, 200);
  const city = (p.get("city") ?? "").trim().slice(0, 100);
  const state = (p.get("state") ?? "").trim().toUpperCase();
  const zip = (p.get("postal_code") ?? "").trim().slice(0, 10);
  if (!line1) return json({ error: "Enter address line 1." }, 400);
  if (!zip && !(city && state)) return json({ error: "Enter a ZIP code, or a city and state." }, 400);

  try {
    // Everything first; if that fails, the street with just the ZIP, then with just city and state,
    // since a wrong city or ZIP is the most common slip
    const attempts: Record<string, string>[] = [{ street: line1, city, state, zip }];
    if (zip && (city || state)) attempts.push({ street: line1, zip });
    if (city && state && zip) attempts.push({ street: line1, city, state });
    let matches: Match[] = [];
    for (const a of attempts) {
      for (const k of Object.keys(a)) if (!a[k]) delete a[k];
      matches = await census(a);
      if (matches.length) break;
    }
    if (!matches.length) return json({ status: "no_match" });

    const m = matches[0];
    const c = m.addressComponents ?? {};
    const street = m.matchedAddress.split(",")[0].trim();
    // Keep what the admin typed when it's the same address and already in mixed case;
    // tidy it when it was typed all in lower or upper case
    const mixed = (t: string) => t !== t.toLowerCase() && t !== t.toUpperCase();
    const pick = (typed: string, found: string, isStreet: boolean) => {
      const tidied = tidy(found, isStreet);
      return typed && norm(typed) === norm(found) && (mixed(typed) || typed === tidied) ? typed : tidied;
    };
    const suggestion = {
      address_line1: pick(line1, street, true),
      city: pick(city, c.city ?? "", false),
      state: (c.state ?? state).toUpperCase(),
      // Keep a typed ZIP+4 when its first five digits match
      postal_code: zip && c.zip && zip.slice(0, 5) === c.zip ? zip : (c.zip ?? zip),
    };
    const same =
      suggestion.address_line1 === line1 && suggestion.city === city && suggestion.state === state && suggestion.postal_code === zip;
    return json({ status: "match", suggestion, matched_address: m.matchedAddress, same, other_matches: matches.length - 1 });
  } catch (e) {
    console.error("address-check error", e instanceof Error ? e.message : e);
    return json({ error: "The address service didn't answer. Try again, or save without checking." }, 502);
  }
});
