// Admin-only user management: create users, reset passwords and two-factor, activate/deactivate.
// Runs with the service role key, so it re-checks that the caller is an active admin.
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const ROLES = ["admin", "region_manager", "location_manager", "staff"] as const;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// Keep in sync with src/lib/password.ts
function passwordProblems(pw: string): string[] {
  const problems: string[] = [];
  if (pw.length < 12) problems.push("at least 12 characters");
  if (!/[a-z]/.test(pw)) problems.push("a lowercase letter");
  if (!/[A-Z]/.test(pw)) problems.push("an uppercase letter");
  if (!/[0-9]/.test(pw)) problems.push("a number");
  if (!/[^A-Za-z0-9]/.test(pw)) problems.push("a symbol");
  return problems;
}

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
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
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  const admin = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    { auth: { persistSession: false, autoRefreshToken: false } },
  );

  const jwt = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
  const { data: userData, error: userErr } = await admin.auth.getUser(jwt);
  if (userErr || !userData.user) return json({ error: "Not signed in" }, 401);
  if (tokenClaim(jwt, "aal") !== "aal2") return json({ error: "Finish two-factor sign-in first" }, 401);
  const caller = userData.user;

  const { data: me } = await admin.from("profiles").select("role, active").eq("id", caller.id).single();
  if (!me || me.role !== "admin" || !me.active) return json({ error: "Admins only" }, 403);

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return json({ error: "Invalid request" }, 400);
  }

  try {
    switch (body.action) {
      case "create": {
        const email = String(body.email ?? "").trim().toLowerCase();
        const password = String(body.password ?? "");
        const fullName = String(body.full_name ?? "").trim() || null;
        const role = String(body.role ?? "staff");
        const phone = String(body.phone ?? "").trim() || null;
        const locationId = role === "admin" ? null : body.location_id ? String(body.location_id) : null;

        if (!EMAIL_RE.test(email)) return json({ error: "Enter a valid email address" }, 400);
        const problems = passwordProblems(password);
        if (problems.length) return json({ error: `Password needs ${problems.join(", ")}` }, 400);
        if (!ROLES.includes(role as typeof ROLES[number])) return json({ error: "Unknown role" }, 400);
        if (role !== "admin" && !locationId) return json({ error: "Choose a location for this user" }, 400);
        if (phone && phone.length > 40) return json({ error: "Phone number is too long" }, 400);

        const { data: existing } = await admin.from("profiles").select("id").ilike("email", email).maybeSingle();
        if (existing) return json({ error: "A user with this email already exists" }, 409);

        const { data: created, error } = await admin.auth.admin.createUser({
          email,
          password,
          email_confirm: true,
          user_metadata: { full_name: fullName },
        });
        if (error) {
          const msg = /already/i.test(error.message) ? "A user with this email already exists" : error.message;
          return json({ error: msg }, 400);
        }

        const { error: profileErr } = await admin
          .from("profiles")
          .update({ role, location_id: locationId, full_name: fullName, phone })
          .eq("id", created.user.id);
        if (profileErr) return json({ error: profileErr.message }, 400);

        return json({ id: created.user.id });
      }

      case "set_password": {
        const id = String(body.user_id ?? "");
        const password = String(body.password ?? "");
        const problems = passwordProblems(password);
        if (problems.length) return json({ error: `Password needs ${problems.join(", ")}` }, 400);
        const { error } = await admin.auth.admin.updateUserById(id, { password });
        if (error) return json({ error: error.message }, 400);
        return json({ ok: true });
      }

      case "set_active": {
        const id = String(body.user_id ?? "");
        const active = Boolean(body.active);
        if (id === caller.id) return json({ error: "You can't deactivate your own account" }, 400);

        const { error: profileErr } = await admin.from("profiles").update({ active }).eq("id", id);
        if (profileErr) return json({ error: profileErr.message }, 400);

        const { error } = await admin.auth.admin.updateUserById(id, {
          ban_duration: active ? "none" : "876000h",
        });
        if (error) return json({ error: error.message }, 400);
        return json({ ok: true });
      }

      case "reset_two_factor": {
        // Lost phone: remove the user's authenticator so they set up a new one at their next sign-in
        const id = String(body.user_id ?? "");
        const { data, error } = await admin.auth.admin.mfa.listFactors({ userId: id });
        if (error) return json({ error: error.message }, 400);
        for (const f of data.factors) {
          const { error: delErr } = await admin.auth.admin.mfa.deleteFactor({ id: f.id, userId: id });
          if (delErr) return json({ error: delErr.message }, 400);
        }
        return json({ ok: true, removed: data.factors.length });
      }

      default:
        return json({ error: "Unknown action" }, 400);
    }
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : "Unexpected error" }, 500);
  }
});
