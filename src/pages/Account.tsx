import { useState } from "react";
import { Alert } from "../components/Alert";
import { PasswordField } from "../components/PasswordField";
import { useApp, useLocationPath } from "../lib/auth";
import { isStrongPassword } from "../lib/password";
import { supabase } from "../lib/supabase";
import { ROLE_LABELS } from "../lib/types";

export function Account() {
  const { profile } = useApp();
  const locationName = useLocationPath(profile?.location_id);
  const [current, setCurrent] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [msg, setMsg] = useState<{ kind: "error" | "success"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  if (!profile) return null;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg(null);
    if (!isStrongPassword(password)) return setMsg({ kind: "error", text: "The new password doesn't meet all the requirements yet." });
    if (password !== confirm) return setMsg({ kind: "error", text: "The new passwords don't match." });
    setBusy(true);
    // Confirm the current password before changing it
    const { error: signInErr } = await supabase.auth.signInWithPassword({ email: profile.email, password: current });
    if (signInErr) {
      setBusy(false);
      return setMsg({ kind: "error", text: "Your current password is incorrect." });
    }
    const { error } = await supabase.auth.updateUser({ password });
    setBusy(false);
    if (error) return setMsg({ kind: "error", text: error.message });
    setCurrent("");
    setPassword("");
    setConfirm("");
    setMsg({ kind: "success", text: "Your password was changed." });
  };

  return (
    <>
      <div className="page-head"><h1>My account</h1></div>
      <div className="grid grid-2">
        <div className="card stack">
          <h2>Profile</h2>
          <div><label>Name</label>{profile.full_name || "—"}</div>
          <div><label>Email</label>{profile.email}</div>
          <div><label>Role</label>{ROLE_LABELS[profile.role]}</div>
          <div><label>Location</label>{profile.role === "admin" ? "All locations" : `${locationName} (and any locations under it)`}</div>
          <p className="muted">Contact an administrator to change your name, role or location.</p>
        </div>
        <form className="card stack" onSubmit={submit}>
          <h2>Change password</h2>
          {msg && <Alert kind={msg.kind}>{msg.text}</Alert>}
          <div className="field">
            <label htmlFor="current">Current password</label>
            <input id="current" type="password" autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} required />
          </div>
          <PasswordField label="New password" value={password} onChange={setPassword} />
          <PasswordField label="Confirm new password" value={confirm} onChange={setConfirm} showRules={false} />
          <button type="submit" disabled={busy}>Change password</button>
        </form>
      </div>
    </>
  );
}
