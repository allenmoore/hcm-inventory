import { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { FunctionsHttpError } from "@supabase/supabase-js";
import { Alert } from "../components/Alert";
import { Modal } from "../components/Modal";
import { PasswordField } from "../components/PasswordField";
import { useApp } from "../lib/auth";
import { locationTree, treeLabel } from "../lib/locations";
import { isStrongPassword } from "../lib/password";
import { errorMessage, supabase } from "../lib/supabase";
import { ROLE_DESCRIPTIONS, ROLE_LABELS, type Profile, type Role } from "../lib/types";
import {
  AddUserIcon, CloseIcon, DeactivateIcon, EditIcon, PasswordIcon, ReactivateIcon, ResetTwoFactorIcon, SaveIcon, ViewAsIcon,
} from "../components/icons";

async function adminUsers(body: Record<string, unknown>) {
  const { data, error } = await supabase.functions.invoke("admin-users", { body });
  if (error) {
    if (error instanceof FunctionsHttpError) {
      const payload = await error.context.json().catch(() => null);
      throw new Error(payload?.error ?? "Request failed");
    }
    throw error;
  }
  return data;
}

export function Users() {
  const { profile: me, locations, reloadProfile, startViewAs } = useApp();
  const navigate = useNavigate();
  const [editing, setEditing] = useState<Profile | null>(null);
  const [users, setUsers] = useState<Profile[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [resetting, setResetting] = useState<Profile | null>(null);
  // Who has set up two-factor sign-in
  const [twoFactorOn, setTwoFactorOn] = useState<Set<string>>(new Set());

  const load = useCallback(async () => {
    const [{ data, error }, tf] = await Promise.all([
      supabase.from("profiles").select("*").order("email"),
      supabase.rpc("two_factor_status"),
    ]);
    if (error) return setError(errorMessage(error));
    setUsers((data as Profile[]) ?? []);
    if (!tf.error) {
      setTwoFactorOn(new Set((tf.data as { user_id: string; enabled: boolean }[]).filter((r) => r.enabled).map((r) => r.user_id)));
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const update = async (u: Profile, patch: Partial<Pick<Profile, "role" | "location_id" | "full_name" | "phone">>) => {
    setError(null);
    setNotice(null);
    const { error } = await supabase.from("profiles").update(patch).eq("id", u.id);
    if (error) return setError(errorMessage(error));
    if (u.id === me?.id) reloadProfile();
    load();
  };

  const changeRole = (u: Profile, role: Role) => {
    if (role === "admin") {
      if (!confirm(`Make ${u.email} an admin? Admins can see and change everything, and aren't tied to a location, so their location will be cleared.`)) return;
      return update(u, { role, location_id: null });
    }
    if (u.role === "admin") setNotice(`Choose a location for ${u.email}. Until then they won't see any inventory.`);
    return update(u, { role });
  };

  const setActive = async (u: Profile, active: boolean) => {
    if (!active && !confirm(`Deactivate ${u.email}? They won't be able to sign in.`)) return;
    try {
      await adminUsers({ action: "set_active", user_id: u.id, active });
      setNotice(`${u.email} was ${active ? "reactivated" : "deactivated"}.`);
      load();
    } catch (e) {
      setError(errorMessage(e));
    }
  };

  const resetTwoFactor = async (u: Profile) => {
    const own = u.id === me?.id;
    const msg = own
      ? "Reset your own two-factor sign-in? You'll set up your authenticator app again the next time you sign in."
      : `Reset two-factor sign-in for ${u.email}? Use this when they've lost or replaced their phone. They'll set up their authenticator app again the next time they sign in.`;
    if (!confirm(msg)) return;
    setError(null);
    setNotice(null);
    try {
      await adminUsers({ action: "reset_two_factor", user_id: u.id });
      setNotice(own ? "Your two-factor sign-in was reset." : `Two-factor sign-in was reset for ${u.email}. They'll set it up again at their next sign-in.`);
      load();
    } catch (e) {
      setError(errorMessage(e));
    }
  };

  return (
    <>
      <div className="page-head">
        <h1>Users</h1>
        <button onClick={() => setCreating(true)}><AddUserIcon />Add user</button>
      </div>
      <Alert>{error}</Alert>
      <Alert kind="success">{notice}</Alert>
      <ul className="muted role-list">
        {(Object.keys(ROLE_LABELS) as Role[]).map((r) => (
          <li key={r}><strong>{ROLE_LABELS[r]}:</strong> {ROLE_DESCRIPTIONS[r]}</li>
        ))}
      </ul>
      <div className="table-wrap stack-mobile">
        <table>
          <thead>
            <tr><th>User</th><th>Role</th><th>Location</th><th>Status</th><th aria-label="Actions"></th></tr>
          </thead>
          <tbody>
            {users.map((u) => (
              <tr key={u.id} style={u.active ? undefined : { opacity: 0.6 }}>
                <td className="stack-title">
                  <strong style={{ color: "#000" }}>{u.full_name || "—"}</strong>
                  <div className="muted">{u.email}</div>
                  {u.phone && <div className="muted"><a href={`tel:${u.phone}`}>{u.phone}</a></div>}
                </td>
                <td data-label="Role">
                  <select value={u.role} onChange={(e) => changeRole(u, e.target.value as Role)} aria-label={`Role for ${u.email}`} disabled={u.id === me?.id}>
                    {Object.entries(ROLE_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                  </select>
                </td>
                <td data-label="Location">
                  {u.role === "admin" ? (
                    <span className="muted">All locations</span>
                  ) : (
                    <select value={u.location_id ?? ""} onChange={(e) => update(u, { location_id: e.target.value || null })} aria-label={`Location for ${u.email}`}>
                      {!u.location_id && <option value="">Not assigned</option>}
                      {locationTree(locations).map((r) => <option key={r.location.id} value={r.location.id}>{treeLabel(r)}</option>)}
                    </select>
                  )}
                </td>
                <td data-label="Status">
                  <div className="status-cell">
                    {u.active ? "Active" : <span className="badge badge-red">Deactivated</span>}
                    {twoFactorOn.has(u.id) ? (
                      <span className="muted">Two-factor on</span>
                    ) : (
                      <span className="muted" title="They'll be asked to set it up at their next sign-in">Two-factor not set up yet</span>
                    )}
                  </div>
                </td>
                <td className="right stack-actions">
                  <div className="row" style={{ justifyContent: "flex-end" }}>
                    {u.role !== "admin" && u.active && u.location_id && (
                      <button
                        className="btn-secondary btn-sm"
                        title="See the app exactly as this user does. Nothing can be changed while you preview."
                        onClick={() => {
                          startViewAs(u);
                          navigate("/");
                        }}
                      >
                        <ViewAsIcon />
                        <span className="label">View as</span>
                      </button>
                    )}
                    <button className="btn-secondary btn-sm" title="Edit user" onClick={() => setEditing(u)}><EditIcon /><span className="label">Edit</span></button>
                    <button className="btn-secondary btn-sm" title="Set password" onClick={() => setResetting(u)}><PasswordIcon /><span className="label">Set password</span></button>
                    {twoFactorOn.has(u.id) && (
                      <button className="btn-secondary btn-sm" title="Lost phone? Remove their authenticator so they set it up again" onClick={() => resetTwoFactor(u)}>
                        <ResetTwoFactorIcon />
                        <span className="label">Reset two-factor</span>
                      </button>
                    )}
                    {u.id !== me?.id && (
                      <button className="btn-secondary btn-sm" title={u.active ? "Deactivate user" : "Reactivate user"} onClick={() => setActive(u, !u.active)}>{u.active ? <DeactivateIcon /> : <ReactivateIcon />}<span className="label">{u.active ? "Deactivate" : "Reactivate"}</span></button>
                    )}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {creating && (
        <CreateUserDialog
          onClose={() => setCreating(false)}
          onCreated={(email) => {
            setCreating(false);
            setNotice(`${email} was added. Share the temporary password with them securely; they can change it under My account.`);
            load();
          }}
        />
      )}
      {editing && (
        <EditUserDialog
          user={editing}
          onClose={() => setEditing(null)}
          onSave={async (patch) => {
            await update(editing, patch);
            setEditing(null);
          }}
        />
      )}
      {resetting && (
        <SetPasswordDialog
          user={resetting}
          onClose={() => setResetting(null)}
          onDone={() => {
            setNotice(`Password updated for ${resetting.email}.`);
            setResetting(null);
          }}
        />
      )}
    </>
  );
}

function CreateUserDialog({ onClose, onCreated }: { onClose: () => void; onCreated: (email: string) => void }) {
  const { locations } = useApp();
  const [email, setEmail] = useState("");
  const [fullName, setFullName] = useState("");
  const [phone, setPhone] = useState("");
  const [role, setRole] = useState<Role>("staff");
  const [locationId, setLocationId] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isStrongPassword(password)) return setError("The password doesn't meet all the requirements yet.");
    if (role !== "admin" && !locationId) return setError("Choose a location for this user.");
    setBusy(true);
    setError(null);
    try {
      await adminUsers({
        action: "create",
        email: email.trim().toLowerCase(),
        full_name: fullName,
        phone,
        role,
        location_id: role === "admin" ? null : locationId || null,
        password,
      });
      onCreated(email.trim().toLowerCase());
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal title="Add user" onClose={onClose}>
      <form className="stack" onSubmit={submit}>
        <Alert>{error}</Alert>
        <div className="field"><label htmlFor="u-email">Email (username)</label><input id="u-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="off" required autoFocus /></div>
        <div className="grid grid-2">
          <div className="field"><label htmlFor="u-name">Full name</label><input id="u-name" value={fullName} onChange={(e) => setFullName(e.target.value)} maxLength={120} /></div>
          <div className="field"><label htmlFor="u-phone">Phone number <span className="hint">(optional)</span></label><input id="u-phone" type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} maxLength={40} /></div>
        </div>
        <div className="grid grid-2">
          <div className="field">
            <label htmlFor="u-role">Role</label>
            <select id="u-role" value={role} onChange={(e) => setRole(e.target.value as Role)}>
              {Object.entries(ROLE_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </div>
          {role !== "admin" && (
            <div className="field">
              <label htmlFor="u-loc">Location</label>
              <select id="u-loc" value={locationId} onChange={(e) => setLocationId(e.target.value)}>
                {!locationId && <option value="">Choose a location</option>}
                {locationTree(locations).map((r) => <option key={r.location.id} value={r.location.id}>{treeLabel(r)}</option>)}
              </select>
            </div>
          )}
        </div>
        <p className="hint muted">{ROLE_DESCRIPTIONS[role]}</p>
        <PasswordField label="Temporary password" value={password} onChange={setPassword} />
        <div className="modal-actions">
          <button type="button" className="btn-secondary" onClick={onClose}><CloseIcon />Cancel</button>
          <button type="submit" disabled={busy}><AddUserIcon />Add user</button>
        </div>
      </form>
    </Modal>
  );
}

function SetPasswordDialog({ user, onClose, onDone }: { user: Profile; onClose: () => void; onDone: () => void }) {
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isStrongPassword(password)) return setError("The password doesn't meet all the requirements yet.");
    setBusy(true);
    try {
      await adminUsers({ action: "set_password", user_id: user.id, password });
      onDone();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal title={`Set password for ${user.email}`} onClose={onClose}>
      <form className="stack" onSubmit={submit}>
        <Alert>{error}</Alert>
        <PasswordField label="New password" value={password} onChange={setPassword} />
        <div className="modal-actions">
          <button type="button" className="btn-secondary" onClick={onClose}><CloseIcon />Cancel</button>
          <button type="submit" disabled={busy}><PasswordIcon />Save password</button>
        </div>
      </form>
    </Modal>
  );
}

function EditUserDialog({
  user,
  onClose,
  onSave,
}: {
  user: Profile;
  onClose: () => void;
  onSave: (patch: { full_name: string | null; phone: string | null }) => Promise<void>;
}) {
  const [fullName, setFullName] = useState(user.full_name ?? "");
  const [phone, setPhone] = useState(user.phone ?? "");
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    await onSave({ full_name: fullName.trim() || null, phone: phone.trim() || null });
    setBusy(false);
  };

  return (
    <Modal title={`Edit ${user.email}`} onClose={onClose}>
      <form className="stack" onSubmit={submit}>
        <div className="field"><label htmlFor="e-name">Full name</label><input id="e-name" value={fullName} onChange={(e) => setFullName(e.target.value)} maxLength={120} autoFocus /></div>
        <div className="field"><label htmlFor="e-phone">Phone number</label><input id="e-phone" type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} maxLength={40} /></div>
        <div className="modal-actions">
          <button type="button" className="btn-secondary" onClick={onClose}><CloseIcon />Cancel</button>
          <button type="submit" disabled={busy}><SaveIcon />Save</button>
        </div>
      </form>
    </Modal>
  );
}
