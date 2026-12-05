import { useState } from "react";
import { Link } from "react-router-dom";
import { BRAND } from "../brand";
import { Alert } from "../components/Alert";
import { supabase } from "../lib/supabase";

export function Login() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const { error } = await supabase.auth.signInWithPassword({ email: email.trim().toLowerCase(), password });
    setBusy(false);
    if (error) {
      setError(
        /banned/i.test(error.message)
          ? "This account has been deactivated. Contact an administrator."
          : "That email and password don't match. Try again or reset your password.",
      );
    }
  };

  return (
    <div className="auth-page">
      <form className="auth-card stack" onSubmit={submit}>
        <img src={BRAND.logo.standard} alt={BRAND.name} className="logo" />
        <h1>Inventory sign in</h1>
        <Alert>{error}</Alert>
        <div className="field">
          <label htmlFor="email">Email</label>
          <input id="email" type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} required />
        </div>
        <div className="field">
          <label htmlFor="password">Password</label>
          <input id="password" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
        </div>
        <button type="submit" disabled={busy} style={{ width: "100%" }}>{busy ? "Signing in…" : "Sign in"}</button>
        <p className="muted" style={{ textAlign: "center" }}>
          <Link to="/forgot-password">Forgot your password?</Link>
        </p>
        <p className="muted" style={{ textAlign: "center" }}>Accounts are created by an administrator.</p>
      </form>
    </div>
  );
}
