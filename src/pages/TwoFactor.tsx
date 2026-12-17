import { useEffect, useRef, useState } from "react";
import { BRAND } from "../brand";
import { Alert } from "../components/Alert";
import { useApp } from "../lib/auth";
import { errorMessage, supabase } from "../lib/supabase";
import { SignOutIcon, TwoFactorIcon } from "../components/icons";

interface Setup {
  factorId: string;
  qr: string;
  secret: string;
  uri: string;
}

const codeProblem = (code: string) => (/^\d{6}$/.test(code) ? null : "Enter the 6-digit code from the app.");

function friendlyError(e: unknown): string {
  const msg = errorMessage(e);
  if (/ip address/i.test(msg)) {
    return "Your internet connection changed while checking the code. Stay on one connection (Wi-Fi or mobile data) and try again.";
  }
  if (/invalid|expired|code/i.test(msg)) {
    return "That code didn't work. Codes change every 30 seconds: enter the newest one. If it keeps failing, check that the time on your phone is set automatically.";
  }
  return msg;
}

/**
 * Two-factor sign-in, required for everyone. "setup": add an authenticator app (Google Authenticator,
 * Microsoft Authenticator, ...) by scanning a QR code. "verify": enter the app's current 6-digit code.
 */
export function TwoFactor({ mode }: { mode: "setup" | "verify" }) {
  const { session, signOut } = useApp();
  const [setup, setSetup] = useState<Setup | null>(null);
  const [factorId, setFactorId] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [showKey, setShowKey] = useState(false);
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    (async () => {
      try {
        const { data, error } = await supabase.auth.mfa.listFactors();
        if (error) throw error;
        if (mode === "verify") {
          const f = data.totp[0];
          if (!f) throw new Error("No authenticator app found for this account. Ask an administrator to reset two-factor.");
          setFactorId(f.id);
          return;
        }
        // Clear any half-finished setup from an earlier visit, then start a new one
        for (const f of data.all.filter((f) => f.factor_type === "totp" && f.status !== "verified")) {
          await supabase.auth.mfa.unenroll({ factorId: f.id });
        }
        const res = await supabase.auth.mfa.enroll({
          factorType: "totp",
          issuer: "HCM Inventory",
          friendlyName: `Authenticator ${new Date().toISOString().slice(0, 16)}`,
        });
        if (res.error) throw res.error;
        setSetup({ factorId: res.data.id, qr: res.data.totp.qr_code, secret: res.data.totp.secret, uri: res.data.totp.uri });
        setFactorId(res.data.id);
      } catch (e) {
        setError(errorMessage(e));
      }
    })();
  }, [mode]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = code.replace(/\s/g, "");
    const problem = codeProblem(clean);
    if (problem) return setError(problem);
    if (!factorId) return;
    setBusy(true);
    setError(null);
    let { error } = await supabase.auth.mfa.challengeAndVerify({ factorId, code: clean });
    // Supabase refuses when the two steps come from different internet addresses, which happens when a
    // phone switches between Wi-Fi and mobile data. Try again a couple of times before giving up.
    for (let tries = 0; error && /ip address/i.test(error.message) && tries < 2; tries++) {
      ({ error } = await supabase.auth.mfa.challengeAndVerify({ factorId, code: clean }));
    }
    setBusy(false);
    if (error) {
      setError(friendlyError(error));
      setCode("");
    }
    // On success the session is upgraded and the app opens by itself
  };

  const codeField = (
    <div className="field">
      <label htmlFor="otp">6-digit code</label>
      <input
        id="otp"
        className="otp-input"
        inputMode="numeric"
        autoComplete="one-time-code"
        pattern="[0-9 ]*"
        maxLength={7}
        value={code}
        onChange={(e) => setCode(e.target.value.replace(/[^\d ]/g, ""))}
        autoFocus
        required
      />
    </div>
  );

  return (
    <div className="auth-page">
      <form className="auth-card stack" onSubmit={submit}>
        <img src={BRAND.logo.standard} alt={BRAND.name} className="logo" />
        {mode === "verify" ? (
          <>
            <h1>Enter your code</h1>
            <p>Open your authenticator app (such as Google Authenticator) and enter the 6-digit code for HCM Inventory.</p>
          </>
        ) : (
          <>
            <h1>Set up two-factor sign-in</h1>
            <p>
              Every account needs a second step to sign in: a code from an authenticator app on your phone. This takes about
              a minute, once.
            </p>
            <ol className="twofa-steps">
              <li>
                Install <strong>Google Authenticator</strong> from the App Store or Google Play (Microsoft Authenticator or
                another authenticator app works too).
              </li>
              <li>In the app, tap <strong>+</strong> and choose <strong>Scan a QR code</strong>.</li>
              <li>Scan this code, then enter the 6-digit code the app shows.</li>
            </ol>
            {setup ? (
              <div className="twofa-qr">
                <div className="twofa-on-phone stack" style={{ gap: 6 }}>
                  <strong>Setting up on this phone?</strong>
                  <a className="btn btn-secondary" href={setup.uri}><TwoFactorIcon />Add to authenticator app</a>
                  <span className="muted">Or scan the code below from another device.</span>
                </div>
                <img src={setup.qr} alt="QR code to add HCM Inventory to your authenticator app" width={200} height={200} />
                {showKey ? (
                  <div className="stack" style={{ gap: 4 }}>
                    <span className="muted">Can&rsquo;t scan? In the app choose <em>Enter a setup key</em>, and enter:</span>
                    <code className="twofa-secret">{setup.secret.match(/.{1,4}/g)?.join(" ")}</code>
                    <span className="muted">Account: {session?.user.email}. Type: time based.</span>
                  </div>
                ) : (
                  <button type="button" className="btn-link" onClick={() => setShowKey(true)}>Can&rsquo;t scan the code?</button>
                )}
              </div>
            ) : (
              !error && <p className="muted">Preparing your code…</p>
            )}
          </>
        )}
        <Alert>{error}</Alert>
        {codeField}
        <button type="submit" disabled={busy || !factorId} style={{ width: "100%" }}>
          <TwoFactorIcon />
          {busy ? "Checking…" : mode === "verify" ? "Verify" : "Turn on and continue"}
        </button>
        {mode === "verify" && (
          <p className="muted" style={{ textAlign: "center" }}>Lost your phone? Ask an administrator to reset your two-factor sign-in.</p>
        )}
        <button type="button" className="btn-secondary" onClick={signOut} style={{ width: "100%" }}>
          <SignOutIcon />Sign out
        </button>
      </form>
    </div>
  );
}
