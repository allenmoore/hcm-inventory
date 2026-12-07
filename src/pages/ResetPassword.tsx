import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { BRAND } from "../brand";
import { Alert } from "../components/Alert";
import { PasswordField } from "../components/PasswordField";
import { useApp } from "../lib/auth";
import { isStrongPassword } from "../lib/password";
import { supabase } from "../lib/supabase";
import { PasswordIcon } from "../components/icons";

/** Shown after following a reset link from email. */
export function ResetPassword() {
  const { setRecovering } = useApp();
  const navigate = useNavigate();
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isStrongPassword(password)) return setError("The password doesn't meet all the requirements yet.");
    if (password !== confirm) return setError("The passwords don't match.");
    setBusy(true);
    const { error } = await supabase.auth.updateUser({ password });
    setBusy(false);
    if (error) return setError(error.message);
    setRecovering(false);
    navigate("/", { replace: true });
  };

  return (
    <div className="auth-page">
      <form className="auth-card stack" onSubmit={submit}>
        <img src={BRAND.logo.standard} alt={BRAND.name} className="logo" />
        <h1>Choose a new password</h1>
        <Alert>{error}</Alert>
        <PasswordField label="New password" value={password} onChange={setPassword} />
        <PasswordField label="Confirm new password" value={confirm} onChange={setConfirm} showRules={false} />
        <button type="submit" disabled={busy} style={{ width: "100%" }}><PasswordIcon />Save password</button>
      </form>
    </div>
  );
}
