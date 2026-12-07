import { useState } from "react";
import { Link } from "react-router-dom";
import { BRAND } from "../brand";
import { Alert } from "../components/Alert";
import { supabase } from "../lib/supabase";
import { BackIcon, MailIcon } from "../components/icons";

export function ForgotPassword() {
  const [email, setEmail] = useState("");
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const { error } = await supabase.auth.resetPasswordForEmail(email.trim().toLowerCase(), {
      redirectTo: `${window.location.origin}/reset-password`,
    });
    setBusy(false);
    if (error) setError(error.message);
    else setSent(true);
  };

  return (
    <div className="auth-page">
      <form className="auth-card stack" onSubmit={submit}>
        <img src={BRAND.logo.standard} alt={BRAND.name} className="logo" />
        <h1>Reset your password</h1>
        {sent ? (
          <Alert kind="success">If an account exists for {email}, we sent a link to reset the password. Check your email.</Alert>
        ) : (
          <>
            <Alert>{error}</Alert>
            <div className="field">
              <label htmlFor="email">Email</label>
              <input id="email" type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} required />
            </div>
            <button type="submit" disabled={busy} style={{ width: "100%" }}><MailIcon />Send reset link</button>
          </>
        )}
        <p className="muted" style={{ textAlign: "center" }}><Link to="/" className="icon-link"><BackIcon />Back to sign in</Link></p>
      </form>
    </div>
  );
}
