import { useState } from "react";
import { Alert } from "../components/Alert";
import { PasswordField } from "../components/PasswordField";
import { useApp, useLocationPath } from "../lib/auth";
import { isStrongPassword } from "../lib/password";
import { errorMessage, supabase } from "../lib/supabase";
import { ROLE_LABELS, type Profile } from "../lib/types";
import { PasswordIcon, SaveIcon } from "../components/icons";

export function Account() {
  const { profile, viewingAs } = useApp();
  if (!profile) return null;
  return (
    <>
      <div className="page-head"><h1>My account</h1></div>
      {viewingAs && (
        <Alert kind="info">This is {viewingAs.full_name || viewingAs.email}'s account page. Changes are turned off while you preview.</Alert>
      )}
      <div className="grid grid-2">
        <ProfileCard key={profile.id} profile={profile} />
        {!viewingAs && <PasswordCard email={profile.email} />}
      </div>
    </>
  );
}

function ProfileCard({ profile }: { profile: Profile }) {
  const { reloadProfile, viewingAs } = useApp();
  const locationName = useLocationPath(profile.location_id);
  const [fullName, setFullName] = useState(profile.full_name ?? "");
  const [phone, setPhone] = useState(profile.phone ?? "");
  const [msg, setMsg] = useState<{ kind: "error" | "success"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const where =
    profile.role === "admin"
      ? "All locations"
      : !profile.location_id
        ? "Not assigned yet"
        : profile.role === "location_manager"
          ? locationName
          : `${locationName} and every location under it`;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg(null);
    setBusy(true);
    const { error } = await supabase.rpc("update_my_profile", { p_full_name: fullName, p_phone: phone });
    setBusy(false);
    if (error) return setMsg({ kind: "error", text: errorMessage(error) });
    await reloadProfile();
    setMsg({ kind: "success", text: "Your profile was saved." });
  };

  return (
    <form className="card stack" onSubmit={submit}>
      <h2>Profile</h2>
      {msg && <Alert kind={msg.kind}>{msg.text}</Alert>}
      <div className="field">
        <label htmlFor="p-name">Name</label>
        <input id="p-name" value={fullName} onChange={(e) => setFullName(e.target.value)} maxLength={120} autoComplete="name" readOnly={Boolean(viewingAs)} />
      </div>
      <div className="field">
        <label htmlFor="p-phone">Phone number</label>
        <input id="p-phone" type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} maxLength={40} autoComplete="tel" placeholder="(910) 555-0123" readOnly={Boolean(viewingAs)} />
      </div>
      {!viewingAs && <button type="submit" disabled={busy}><SaveIcon />Save profile</button>}
      <div><label>Email (username)</label>{profile.email}</div>
      <div><label>Role</label>{ROLE_LABELS[profile.role]}</div>
      <div><label>Location</label>{where}</div>
      <p className="muted">To change your email, role or location, contact an administrator.</p>
    </form>
  );
}

function PasswordCard({ email }: { email: string }) {
  const [current, setCurrent] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [msg, setMsg] = useState<{ kind: "error" | "success"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg(null);
    if (!isStrongPassword(password)) return setMsg({ kind: "error", text: "The new password doesn't meet all the requirements yet." });
    if (password !== confirm) return setMsg({ kind: "error", text: "The new passwords don't match." });
    setBusy(true);
    // Confirm the current password before changing it
    const { error: signInErr } = await supabase.auth.signInWithPassword({ email, password: current });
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
    <form className="card stack" onSubmit={submit}>
      <h2>Change password</h2>
      {msg && <Alert kind={msg.kind}>{msg.text}</Alert>}
      <div className="field">
        <label htmlFor="current">Current password</label>
        <input id="current" type="password" autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} required />
      </div>
      <PasswordField label="New password" value={password} onChange={setPassword} />
      <PasswordField label="Confirm new password" value={confirm} onChange={setConfirm} showRules={false} />
      <button type="submit" disabled={busy}><PasswordIcon />Change password</button>
    </form>
  );
}
