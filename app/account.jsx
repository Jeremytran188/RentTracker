import { useState } from "react";
import { serviceError, tr } from "./i18n.mjs";
import { validationMessage } from "./language";

export default function Account({ user, cloud, changePassword, logout }) {
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [sent, setSent] = useState(false);

  async function changeEmail(event) {
    event.preventDefault();
    if (busy) return;
    const email = event.currentTarget.elements.email.value.trim();
    if (email.toLowerCase() === user.email.toLowerCase()) {
      setError("Enter a different email address.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const { error } = await cloud.auth.updateUser({ email }, { emailRedirectTo: location.origin });
      if (error) throw error;
      setSent(true);
      setEditing(false);
    } catch (error) {
      setError(serviceError(error));
    } finally {
      setBusy(false);
    }
  }

  return <>
    <div className="row notice">
      <span>{user.email}</span>
      <button disabled={editing} onClick={() => {
        setSent(false);
        setError("");
        setEditing(true);
      }}>{tr("Change email")}</button>
      <button onClick={changePassword}>{tr("Change password")}</button>
      <button onClick={logout}>{tr("Sign out")}</button>
    </div>
    {editing && <form className="access-section" onSubmit={changeEmail} onInvalid={validationMessage}>
      <label>{tr("New email address")}
        <input required autoFocus disabled={busy} type="email" name="email" autoComplete="email" maxLength={320} />
      </label>
      {error && <p role="alert">{tr(error)}</p>}
      <div className="flex flex-wrap gap-2">
        <button className="primary" disabled={busy}>{busy ? tr("Please wait…") : tr("Send confirmation")}</button>
        <button type="button" disabled={busy} onClick={() => setEditing(false)}>{tr("Cancel")}</button>
      </div>
    </form>}
    {sent && <p className="access-section" role="status">
      {tr("Check both your current and new inboxes to confirm the change.")}
    </p>}
  </>;
}
