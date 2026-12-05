import { useId, useState } from "react";
import { PASSWORD_RULES } from "../lib/password";

export function PasswordField({
  label,
  value,
  onChange,
  showRules = true,
  autoComplete = "new-password",
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  showRules?: boolean;
  autoComplete?: string;
}) {
  const id = useId();
  const [show, setShow] = useState(false);
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <div className="input-group">
        <input
          id={id}
          type={show ? "text" : "password"}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          autoComplete={autoComplete}
          required
        />
        <button type="button" className="btn-secondary btn-sm" onClick={() => setShow((s) => !s)}>
          {show ? "Hide" : "Show"}
        </button>
      </div>
      {showRules && (
        <ul className="pw-rules">
          {PASSWORD_RULES.map((r) => (
            <li key={r.label} className={r.test(value) ? "ok" : ""}>{r.label}</li>
          ))}
        </ul>
      )}
    </div>
  );
}
