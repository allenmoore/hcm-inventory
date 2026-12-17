// Download a photo from a link in an import file and hand it back to the browser, which resizes it
// and saves its own copy. Done here because most image hosts don't let web pages fetch their files.
// Admins only, since only admins import.
//
//   GET ?url=https://lnk.sortly.co/v2/downloads/photo/...
//   -> the image bytes (JPEG, PNG, WebP or GIF), or { error } as JSON
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
};

const MAX_BYTES = 15 * 1024 * 1024;
const MAX_REDIRECTS = 5;

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });
}

/** Only public https hosts by name: no IP addresses, localhost or internal names. */
function allowedUrl(raw: string): URL | null {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return null;
  }
  if (u.protocol !== "https:" || u.username || u.password) return null;
  if (u.port && u.port !== "443") return null;
  const host = u.hostname.toLowerCase();
  if (!host.includes(".") || host.startsWith("[") || /^[\d.]+$/.test(host)) return null;
  if (/(^|\.)(localhost|local|internal|intranet|lan|home|corp)$/.test(host)) return null;
  if (host.endsWith(".supabase.co") || host.endsWith(".supabase.com")) return null;
  return u;
}

/** Tell the image type from its first bytes rather than trusting the server's label. */
function imageType(b: Uint8Array): string | null {
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return "image/png";
  if (b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46) return "image/gif";
  if (b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 &&
      b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50) return "image/webp";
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
  const { data: me } = await admin.from("profiles").select("role, active").eq("id", userData.user.id).single();
  if (!me?.active || me.role !== "admin") return json({ error: "Admins only" }, 403);

  const raw = (new URL(req.url).searchParams.get("url") ?? "").trim();
  let url = allowedUrl(raw);
  if (!url) return json({ error: "The photo link must be a public https:// address." }, 400);

  // Follow redirects ourselves so every hop gets the same checks
  let res: Response | null = null;
  try {
    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
      res = await fetch(url, {
        redirect: "manual",
        headers: { "User-Agent": "HCM-Inventory/1.0 (hcm-inventory.netlify.app)", Accept: "image/*" },
        signal: AbortSignal.timeout(20000),
      });
      if (res.status >= 300 && res.status < 400 && res.headers.get("location")) {
        await res.body?.cancel();
        const next = allowedUrl(new URL(res.headers.get("location")!, url).toString());
        if (!next) return json({ error: "The photo link redirects somewhere that isn't allowed." }, 400);
        url = next;
        res = null;
        continue;
      }
      break;
    }
  } catch {
    return json({ error: "Couldn't reach the photo link." }, 502);
  }
  if (!res) return json({ error: "The photo link redirects too many times." }, 502);
  if (res.status === 401 || res.status === 403) {
    await res.body?.cancel();
    return json({ error: "The photo link needs a sign-in or has expired." }, 502);
  }
  if (res.status === 404 || res.status === 410) {
    await res.body?.cancel();
    return json({ error: "No photo at that link (it may have expired)." }, 502);
  }
  if (!res.ok || !res.body) {
    await res.body?.cancel();
    return json({ error: `The photo link answered with an error (${res.status}).` }, 502);
  }
  const declared = Number(res.headers.get("content-length") ?? 0);
  if (declared > MAX_BYTES) {
    await res.body.cancel();
    return json({ error: "The photo is larger than 15 MB." }, 413);
  }

  const chunks: Uint8Array[] = [];
  let size = 0;
  const reader = res.body.getReader();
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_BYTES) {
        await reader.cancel();
        return json({ error: "The photo is larger than 15 MB." }, 413);
      }
      chunks.push(value);
    }
  } catch {
    return json({ error: "The photo download was cut off." }, 502);
  }
  const bytes = new Uint8Array(size);
  let at = 0;
  for (const c of chunks) {
    bytes.set(c, at);
    at += c.byteLength;
  }

  const type = imageType(bytes);
  if (!type) return json({ error: "The link isn't a JPEG, PNG, WebP or GIF picture." }, 415);

  return new Response(bytes, {
    headers: { ...corsHeaders, "Content-Type": type, "Cache-Control": "private, no-store" },
  });
});
