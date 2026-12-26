import { validationMessage } from "./language";
import ManagerGuide from "./manager-guide";
import { tr, serviceError } from "./i18n.mjs";
﻿import { useEffect, useState } from "react";

export default function SharedAccess({ cloud, user, ensurePortfolio, open }) {
  const [outgoing, setOutgoing] = useState([]);
  const [incoming, setIncoming] = useState([]);
  const [busy, setBusy] = useState(true);
  const [message, setMessage] = useState("");
  const [email, setEmail] = useState("");

  async function refresh(change, success = "") {
    setBusy(true);
    setMessage("");
    try {
      if (change) {
        const result = await change();
        if (typeof result === "string") success = result;
      }
      const [sent, received] = await Promise.all([
        cloud.from("portfolio_managers").select().eq("owner", user.id).order("email").throwOnError(),
        cloud.rpc("shared_portfolios").throwOnError(),
      ]);
      setOutgoing(sent.data);
      setIncoming(received.data);
      setMessage(success);
    } catch (error) {
      setMessage(error.code === "23505"
        ? "This manager already has access or a pending invitation."
        : error.code === "PGRST205" || error.code === "PGRST202"
          ? "Shared access needs the 002_shared_access database migration."
          : serviceError(error));
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => { refresh(); }, []);

  useEffect(() => {
    const url = new URL(window.location.href);
    const id = url.searchParams.get("invitation");
    if (!id || !incoming.some(item => item.id === id)) return;
    document.getElementById("invitation-" + id)?.scrollIntoView({ block: "center" });
    url.searchParams.delete("invitation");
    window.history.replaceState(window.history.state, "", url);
  }, [incoming]);

  function invite(event) {
    event.preventDefault();
    const address = email.trim().toLowerCase();
    if (address === user.email.toLowerCase()) return setMessage("Enter another person's email.");
    if (!confirm(tr("Allow {{email}} to view, export and edit your entire portfolio once they accept?", { email: address }))) return;
    refresh(async () => {
      await ensurePortfolio();
      const { data } = await cloud.from("portfolio_managers").insert({ email: address }).select("id").single().throwOnError();
      setEmail("");
      return emailInvitation(data.id, address);
    });
  }

  async function emailInvitation(id, address) {
    try {
      const { data: { session } } = await cloud.auth.getSession();
      const response = await fetch("/api/invitations", {
        method: "POST", keepalive: true,
        headers: { Authorization: "Bearer " + session.access_token, "Content-Type": "application/json" },
        body: JSON.stringify({ id }),
      });
      if (response.status === 503) return tr("Invitation saved. Email is not configured on this server.");
      if (response.status === 204) return tr("Invitation emailed to {{email}}.", { email: address });
    } catch { /* The invitation is still available in Settings. */ }
    return tr("Email delivery unconfirmed. Ask {{email}} to open Settings in Rent Tracker.", { email: address });
  }

  function remove(id, question) {
    if (confirm(tr(question)))
      refresh(() => cloud.from("portfolio_managers").delete().eq("id", id).throwOnError(), "Access list updated.");
  }

  return (
    <article>
      <header>
        <h2>{tr("Shared access")}</h2>
        <button disabled={busy} onClick={() => refresh()}>{tr("Refresh")}</button>
      </header>
      <div className="access-section">
        <h3>{tr("Shared with me")}</h3>
        {!busy && !incoming.length && <p>{tr("You have no invitations to manage other portfolios.")}</p>}
      </div>
      {incoming.map((item) => (
        <div className="row notice" id={"invitation-" + item.id} key={item.id}>
          <strong>{item.owner_email}</strong>
          {item.accepted ? (
            <>
              <button disabled={busy} onClick={() => open(item)}>{tr("Open portfolio")}</button>
              <button disabled={busy} onClick={() => remove(item.id, "Leave this portfolio? You’ll need a new invitation to return.")}>{tr("Leave")}</button>
            </>
          ) : (
            <button disabled={busy} className="primary" onClick={() =>
              refresh(() => cloud.rpc("accept_portfolio", { invitation: item.id }).throwOnError(), "Invitation accepted. Open the portfolio to start managing it.")
            }>{tr("Accept invitation")}</button>
          )}
        </div>
      ))}
      <div className="access-section">
        <h3>{tr("Managers of my portfolio")}</h3>
        <details className="my-2">
          <summary className="cursor-pointer font-semibold">{tr("How to add a manager")}</summary>
          <ManagerGuide />
        </details>
        <form onInvalid={validationMessage} onSubmit={invite}>
          <p>{tr("Managers can view, export and edit all current and future properties, tenant details and financial records. Only you can share access.")}</p>
          <label>{tr("Manager email")}
            <input required disabled={busy} type="email" maxLength={320} value={email} onChange={(e) => setEmail(e.target.value)} />
          </label>
          <p>{tr("Invitations expire in 7 days.")}</p>
          <button className="primary mt-3" disabled={busy}>{tr("Send invitation email")}</button>
        </form>
      </div>
      {outgoing.map((item) => (
        <div className="row notice" key={item.id}>
          <span>{item.email}<small>{item.manager ? tr("Active") :
            Date.parse(item.expires_at) <= Date.now() ? tr("Expired") : tr("Pending")}</small></span>
          {!item.manager && Date.parse(item.expires_at) > Date.now() + 167 * 3600000 && (
            <button disabled={busy} onClick={() => refresh(() => emailInvitation(item.id, item.email))}>
              {tr("Resend invitation email")}
            </button>
          )}
          <button disabled={busy} onClick={() => remove(item.id, tr("Remove access for {{email}}?", { email: item.email }))}>
            {item.manager ? tr("Revoke access") : tr("Remove invitation")}
          </button>
        </div>
      ))}
      {(busy || message) && <p className="access-section" role="status">{busy ? tr("Updating shared access…") : tr(message)}</p>}
    </article>
  );
}
