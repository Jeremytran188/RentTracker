import { tr } from "./i18n.mjs";

export default function ManagerGuide() {
  return (
    <ol className="list-decimal pl-5 space-y-3 my-3 leading-relaxed">
      <li>
        <strong>{tr("Settings")} → {tr("Shared access")} → {tr("Managers of my portfolio")}</strong>
        <p>{tr("Managers can view, export and edit all current and future properties, tenant details and financial records. Only you can share access.")}</p>
      </li>
      <li>{tr("Enter their email, select Send invitation email and confirm. They have 7 days to accept.")}</li>
      <li>
        {tr("Ask them to sign in or register with the invited email and follow these steps.")}
        <strong className="block">{tr("Settings")} → {tr("Shared with me")} → {tr("Accept invitation")} → {tr("Open portfolio")}</strong>
      </li>
      <li>{tr("Select Refresh in Shared access. When their status is Active, you can manage the portfolio together.")}</li>
    </ol>
  );
}
