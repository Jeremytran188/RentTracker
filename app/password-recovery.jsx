import { useEffect, useState } from "react";
import { House, MailCheck } from "lucide-react";
import { tr, serviceError } from "./i18n.mjs";
import { validationMessage } from "./language";

export function Brand() {
  return <strong className="brand"><House size={24} /> <span>RentTracker</span></strong>;
}

export function recoveryRedirect() {
  return [location.hash, location.search].some(part => {
    const params = new URLSearchParams(part.slice(1));
    return params.get("type") === "recovery" ||
      (!params.has("type") && params.get("error_code") === "otp_expired");
  });
}

export function ResetRequest({ auth, initialEmail = "", onSignIn }) {
  const [email, setEmail] = useState(initialEmail);
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [lastRequest, setLastRequest] = useState(null);
  const [now, setNow] = useState(0);
  const remaining = lastRequest ? Math.max(0, Math.ceil((lastRequest.until - now) / 1000)) : 0;
  const seconds = lastRequest?.email === email.trim().toLowerCase() ? remaining : 0;

  useEffect(() => {
    if (!lastRequest) return;
    const timer = setInterval(() => {
      const time = Date.now();
      setNow(time);
      if (time >= lastRequest.until) clearInterval(timer);
    }, 1000);
    return () => clearInterval(timer);
  }, [lastRequest]);

  async function send(event) {
    event.preventDefault();
    if (busy || seconds) return;
    setBusy(true);
    setMessage("");
    try {
      const { error } = await auth.resetPasswordForEmail(email.trim(), {
        redirectTo: location.origin + "/reset-password",
      });
      if (error && error.code !== "user_not_found") throw error;
      if (sent) setMessage("Reset link requested again.");
      setSent(true);
      const time = Date.now();
      setNow(time);
      setLastRequest({ email: email.trim().toLowerCase(), until: time + 60000 });
    } catch (error) {
      setMessage(serviceError(error));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="recovery" onInvalid={validationMessage} onSubmit={send}>
      {sent ? (
        <>
          <MailCheck aria-hidden="true" />
          <h1>{tr("Check your email")}</h1>
          <p role="status">{tr("If an account exists for {{email}}, we’ll send a password reset link.", { email })}</p>
          <p>{tr("Check your spam folder if the email doesn’t arrive.")}</p>
        </>
      ) : (
        <>
          <h1>{tr("Reset password")}</h1>
          <p>{tr("Enter your account email to request a reset link.")}</p>
          <label>
            {tr("Email")}
            <input required name="email" type="email" autoComplete="email" value={email}
              disabled={busy} onChange={event => setEmail(event.target.value)} />
          </label>
        </>
      )}
      {message && <p role="status">{tr(message)}</p>}
      <button className="primary" disabled={busy || seconds > 0}>
        {busy ? tr("Please wait…") : seconds ? tr("Resend in {{seconds}}s", { seconds })
          : sent ? tr("Resend email") : tr("Send reset link")}
      </button>
      {sent && <button type="button" disabled={busy} onClick={() => {
        setSent(false);
        setMessage("");
        setEmail("");
      }}>{tr("Use another email")}</button>}
      <button type="button" disabled={busy} onClick={onSignIn}>{tr("Sign in")}</button>
    </form>
  );
}
