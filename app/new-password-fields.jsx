"use client";

import { useEffect, useMemo, useState } from "react";
import { CircleCheck, CircleAlert, Eye, EyeOff } from "lucide-react";
import { tr } from "./i18n.mjs";

const minimum = 8;

// Check the actual fields at submit time, including values supplied by autofill.
export function validateNewPassword(form) {
  const { password, confirmation } = form.elements;
  const tooShort = password.value.length < minimum;
  if (!tooShort && password.value === confirmation.value) return true;
  const field = tooShort ? password : confirmation;
  field.setCustomValidity(tooShort ? tr("Use at least 8 characters.") : tr("Passwords don’t match."));
  field.reportValidity();
  field.setCustomValidity("");
  return false;
}

export function PasswordField({ name, label, ...props }) {
  const [visible, setVisible] = useState(false);
  const Icon = visible ? EyeOff : Eye;
  return (
    <div className="password-field">
      <label htmlFor={name}>{label}</label>
      <div>
        <input id={name} name={name} required type={visible ? "text" : "password"}
          autoComplete="new-password" spellCheck={false} {...props} />
        <button type="button" aria-controls={name}
          aria-label={visible ? tr("Hide password") : tr("Show password")}
          onClick={() => setVisible(!visible)}>
          <Icon size={19} aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}

function PasswordStrength({ password }) {
  const [estimate, setEstimate] = useState(null);
  useEffect(() => {
    import("zxcvbn").then(module => setEstimate(() => module.default))
      .catch(() => setEstimate(false));
  }, []);

  const level = useMemo(() => {
    if (!password) return 0;
    if (password.length < minimum) return 1;
    if (!estimate) return 0;
    // Bound scoring work on long pastes without limiting the submitted password.
    const { score } = estimate(password.slice(0, 64), ["RentTracker"]);
    return score <= 1 ? 1 : score === 2 ? 2 : 3;
  }, [estimate, password]);

  const hint = password.length < minimum ? tr("Use at least 8 characters.")
    : level === 1 ? tr("Try a longer, less predictable password.")
    : level === 2 ? tr("Try adding more unrelated words.")
    : estimate === false ? tr("Password strength unavailable.") : "";
  return (
    <div className="password-strength" data-level={level} id="password-strength" role="status">
      <div className="strength-bar" aria-hidden="true">
        {[1, 2, 3].map(n => <span key={n} className={n <= level ? "filled" : ""} />)}
      </div>
      {level > 0 && <strong>{[null, tr("Weak"), tr("Fair"), tr("Strong")][level]}</strong>}
      {hint}
    </div>
  );
}

export default function NewPasswordFields({ label }) {
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [checked, setChecked] = useState(false);
  const matches = password.length >= minimum && confirmation === password;
  const mismatch = Boolean(confirmation && confirmation !== password &&
    (checked || confirmation.length >= password.length));

  return (
    <>
      <PasswordField name="password" label={label} minLength={minimum}
        aria-describedby="password-strength" onChange={e => setPassword(e.target.value)} />
      <PasswordStrength password={password} />
      <PasswordField name="confirmation" label={tr("Confirm password")}
        aria-describedby="password-match" aria-invalid={mismatch}
        onBlur={() => setChecked(true)} onInvalid={() => setChecked(true)}
        onChange={e => {
          setConfirmation(e.target.value);
          setChecked(false);
        }} />
      <div className="password-match" id="password-match" role="status" data-mismatch={mismatch}>
        {matches && <><CircleCheck size={16} aria-hidden="true" />{tr("Passwords match.")}</>}
        {mismatch && <><CircleAlert size={16} aria-hidden="true" />{tr("Passwords don’t match.")}</>}
      </div>
    </>
  );
}
