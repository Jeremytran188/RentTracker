# RentTracker

A Next.js landlord dashboard for recording manual transactions. No payment processing or tenant accounts.

## Local demo

Use Node 22 and npm. On Windows PowerShell use npm.cmd if script execution is restricted.

```sh
npm ci
npm run dev -- --hostname 127.0.0.1
```

Open http://127.0.0.1:3000. With both Supabase environment variables absent, development mode saves your workspace in browser local storage. Anyone using that browser profile can access it. Use sample information only. Settings → Clear demo records starts an empty portfolio. Production builds require Supabase.

On an empty dashboard, choose **Add vacant properties** to add vacant rooms or **Set up my first rental** to follow the highlighted actions in **Properties**. Choosing **Entire property** completes the room step automatically. Select **Rent out** to add a tenant and set the rent together.

Return to **Dashboard** to continue setup from your saved records. If all properties are archived and there are no agreements, choose **View archived properties** and then **Restore property**. After you save your first agreement, the dashboard shows any remaining move-in payments.

Choose **Explore with demo data** to practice with temporary records. Exiting or refreshing discards demo edits. You can reopen the demo from **Settings** at any time.

### Home page and sign-in

With Supabase configured, signed-out visitors see the home page at `/`. `/?sign-in` opens the sign-in form and `/?demo` opens the demo without an account. Links from emails and alerts, and the installed app, go straight to the form. Local mode without Supabase keys still opens your workspace.

The home page plays `public/renttracker-demo.mp4`. Replace that file and its picture, `renttracker-demo.webp`, to change the video.

### Guided demo

Choose **Explore with demo data** → **Start rental setup**. Use fictional details.

1. Open **Properties** → **Add property**. Try Sunrise House at 12 Oak Street. Choose **Multiple rooms** and **Save**.
2. Select **+ Add room** on the new property, enter Studio 1 and select **Save**. Choosing **Entire property** in step 1 creates the unit automatically and skips this step.
3. Stay on **Properties** and select **Rent out** beside the room you just added.
4. Under **Tenant**, choose **+ Create new tenant** and enter Alex Morgan. Enter $900 rent, keep today’s move-in date, choose **No separate bills**, then **Review** and **Confirm**.
5. On **Agreements**, find the new tenant’s card. Under **Move-in payments**, select **Record rent**, check the details and select **Save**. A partial payment toward the first rent period also counts.
6. Open **Dashboard** → **Income & expenses** and check rent received and the collection rate. Use **Clear filters** if the guide says the payment is hidden. Opening **View receipt** directly leaves this exercise available.
7. Select **Payment history** in the income summary. Check the highlighted payment and select **Continue** beside it.
8. Practice collecting overdue rent from a sample tenant. Follow the highlights to **Overdue rent** and **Record**, then save a full or partial payment. Check the confirmation.
9. Optionally open **Settings** → **Shared access**, try the example manager email and confirm the simulated invitation. The demo sends no email and grants no access.
10. Select **Finish tour** to explore freely, or **Exit demo** to return to your portfolio.

**Back** reviews earlier instructions without changing saved records. **Resume tour** returns to the current task. **Skip step** moves ahead using sample records when needed. **Skip to sample payment** starts with a sample tenant’s overdue rent. **End tour** stops the instructions and keeps the demo open.

**Payments → Payment history** includes rent, bills, credit refunds and deposit activity. Choose **Filters → Transaction type** to narrow the list before exporting it. **Dashboard → Income & expenses → Export CSV → Transactions** exports all transaction types matching the report filters. **Direction** and **Cash movement** show money in as positive and money out as negative. Voided rows and deposits you only kept or applied show zero, so the column can be added up.

### Set up a rental

- In **Properties**, choose **Entire property** to create a single unit named Whole property, or **Multiple rooms** to add rooms individually. Use **Save and add another** to stay on the same property. Room names must be unique within a property, including archived rooms.
- Choose **Rent out** on a vacant room. Select an existing tenant or **Create new tenant**. An inline contact is saved when you confirm the agreement. In **Tenants**, **Save tenant** stores a standalone contact and **Save and assign room** saves the contact before starting setup.
- Enter the move-in and optional move-out dates. Unavailable rooms have an overlapping agreement. Leaving move-out blank requests an ongoing stay, so future bookings also count.
- Choose how to handle bills. Review rent, deposit and bill arrangements, then expand **Rent schedule** to check individual periods. Confirm the agreement and use the payment shortcuts for money already received, or choose **Done**.

After saving an agreement, **Move-in payments** shows the deposit (if required) and first rent period, including rent due later. Select the heading to hide or show the payment rows. The remaining amount stays visible. **Unpaid rent and bills through today** excludes the deposit and future charges.

Use **Record deposit** or **Record rent** for partial payments. If both remaining amounts were received together, choose **Record both payments**, check the amounts, date and payment method, then select **Confirm**. This saves two separate entries. When the balance reaches zero, select the confirmation to review the receipts. After navigation or a refresh, only unpaid items appear on active and upcoming agreements. To see received items again, open **Move-in payments** from the agreement’s actions menu.

Open **Schedule** to review charges. Select **Record** on a charge to pay that specific period, or choose **Record payment** and allocate rent oldest first to cover several periods. Review the breakdown before confirming a payment that spans periods or leaves credit. Choose **View receipt** after saving to open the recorded entry.

Payments opens on unpaid charges through seven days from today, including overdue charges. **Next 7 days** covers tomorrow through day seven. **Rent due soon** on Dashboard combines today and those seven days. Select a time card to replace the period, use **Filters → Period** for other dates, or **Clear filters** for the full schedule. **Filters → Charges** switches between all charges, everything unpaid, unpaid rent and unpaid bills, and the time cards follow it. Sort the charges from the list heading. **Charges** and **Payment history** keep separate due-date and receipt-date ranges while sharing the selected property, room, tenant and agreement.

Use Payment history to inspect allocations, export payments or void a mistake before entering its replacement. Dashboard transaction exports include deposit transactions.

### Requests and property expenses

Use **Expenses → Add expense** to record landlord spending, including repairs to vacant rooms, insurance and maintenance of common areas. Choose just the property for an expense that covers the whole building. Room, tenant, agreement and request links are optional. The actions menus in **Properties** also start an expense for a property or room. Receipts use the same compressed photo storage as handover photos.

Use **Requests** to track work for tenants who are renting now. Choose **Add request** on **Requests** or from the actions menu of a rented room, its property, the tenant or the agreement, then select the tenant. The option is hidden for vacant rooms and for agreements that are upcoming, ended or cancelled. The first time you add a request, the form guides you through three steps: **Request**, **Details** and **Notes and photos**. Choose **Show all fields** to leave the guide and keep what you entered. The field or button to use next is outlined in green. After you save, **Requests** opens and points out **Add cost** and then **Mark as done** on the new request. Each owner or manager sees the guide until they save their first request. While the list has no requests, **Requests** also points out **Add request**. Once a tenant is renting and the first move-in payments are recorded, the menu points out **Requests** until that person opens it or adds a request. On a phone, **Dashboard** points out the menu button first. This is remembered in the browser, so it can show once more on another device. Record repairs to vacant rooms and common areas under **Expenses**. **Request date** is the day it happened. It starts as today and can be earlier, but not in the future. Requests saved before this rule stay in the list and can still be edited or completed, including viewing requests. To attach one to a tenant who has since moved in, choose **Edit request** and select them under **Tenant**. Each request has its own notes and timeline, and stays open until you choose **Mark as done**, which shows it as **Completed**. **Undo** in the confirmation or **Reopen** on the card opens it again. Requests saved with an earlier status such as **In progress** show as **Open**. **Declined** and **Cancelled** ones keep that label until you reopen them. Completing a request leaves unpaid costs unpaid. **Sort by** orders open requests by due date, by priority or with the newest first. Completed ones stay below, with the latest finished first.

Once you know a cost, use **Add cost** on the request. Add one for each invoice. A cost has no date of its own to enter besides the payment date. It takes the request date, which also dates the tenant's bill, and correcting the request date updates both. Costs saved earlier with a different expense date keep it. The request lists them with who pays, whether the tenant has paid their part and a total that leaves out voided costs. Select a cost to see its details, edit it or void it. **Record payment** beside a cost records what a tenant owes for it without leaving the request. Under **Split between**, tick everyone who pays a part. The landlord is ticked to start with. Shares are equal unless you set **Allocation** to **Manual**, where you type each tenant's share and the landlord covers the rest. Record a tenant's direct payment to a supplier separately from landlord spending. Saving a cost with a tenant share also adds one custom bill for that share to **Bills**, due on the **Tenant bill due** date you choose. The share stays unpaid until you record the tenant's payment on the request or on that bill. The landlord's part has no status, because the landlord pays the supplier either way. It only has a payment date. The bill is independent of utility arrangements and needs an agreement. No deposit deduction is made. Editing the cost updates that bill, including its name, dates and shares. If tenants no longer owe anything, saving cancels it. A tenant's share can't go below what they have already paid, so void that payment first. When others rent in the property on the request date or the payment date, **Split between** lists all of those tenants, whatever their bill arrangements. The tenants go on one bill, and the request shows what each one owes. For an expense without a request, tick **Tenant** and choose their agreement below the list. For a cost you already recorded as paid by the landlord, **Split cost** opens the same list. To change the shares later, edit the cost or that bill. Cancelling it leaves the cost with the landlord, and you can split it again. For purchases and replacements, the inventory button names the room, such as **Add to Room 102 inventory**. It adds an item to the linked handover, or to the room template when there is no agreement.

**Expenses** lists spending and totals what the landlord paid, what tenants still owe on their shares, which invoices the landlord hasn't paid and what tenants pay directly. When a tenant still owes a share, the main amount on an expense is that debt, with the total under it. Otherwise it's the total. A badge beside the name says when the share is due, or **To bill tenant** if it has no bill yet. Choose **Record payment** to enter what a tenant paid without opening their bill. The details say who paid the supplier. If a tenant has paid part, or several tenants owe, each one's share has its own line. **Edit expense**, **View request**, **View tenant’s bill** and **Void expense** are in the actions menu. The number beside the heading leaves out voided expenses, which are counted separately. **Payment status** separates **Paid by landlord**, which includes costs a tenant still owes a share of, from **Paid by tenant**. **Unpaid**, **Due soon** and **Overdue** follow the tenant's bill when there is a tenant share. **Unpaid invoices** lists only what the landlord still owes suppliers. Filter by payment date, or by the bill's end date for unpaid invoices. Sort the list from its heading by newest first, highest amount within each currency, or earliest due date. Sorting by due date puts what is still owed above paid expenses. Sorting by amount or due date keeps voided expenses at the end. The CSV includes the status, due date and void reason, in the order shown. Paid landlord outlays count in full in **Dashboard → Income & expenses** on the payment date, including costs awaiting reimbursement. Unpaid invoices, voided expenses and direct tenant spending are excluded.

Choose **Request** when you add or edit an expense to link it to a request for the same property and room. The picker appears when there is a request to choose. Declined and cancelled requests aren't offered. Choose **—** to unlink it. Both changes stay on the request's timeline. A repeating expense or provider invoice can't be linked.

A tenant share that has no bill yet is counted under **To bill tenant** on **Overview** and in the **Payment status** filter. This happens when the cost was saved without an agreement or before bills were added automatically, or when you cancel its bill. Choose **Create tenant bill** to bill it. Editing the cost also bills it, but only if you change the tenant share or agreement. If you decide not to charge the tenant, edit the expense and leave only **Landlord** ticked.

Each change to a request or its expenses, with the old and new values, is in the **History** of that request, which appears after the first change. An expense without a request has its own **Change history**, which appears after the first change. **Settings → Activity history** lists them too, without the values. Use **Void expense** with a reason to correct a mistake. Voided expenses stay in the list and leave every total. Cancel a linked tenant bill first. **Void expense** opens it for you if there is one.

Only a provider invoice recorded from a bill can be saved as unpaid. It can have an invoice due date, shown as **Due soon** within seven days, **Due today** on the day and then **Overdue**. A cost the tenant pays the supplier directly counts as paid by the tenant on its payment date, so record it once they have paid. Other expenses saved as unpaid before this rule stay unpaid until you edit them, which records the payment date shown in the form. For regular costs choose **Repeats**. The next one appears on **Expenses** and **Overview** a week before it's expected. Choose **Record expense**, **Skip once** or **Stop repeating**. Nothing is recorded automatically, and the dates a cost repeats don't send push reminders. An unpaid provider invoice with a due date does.

For cloud portfolios, apply [008_requests.sql](supabase/migrations/008_requests.sql) after 007 and run [check-access.sql](supabase/check-access.sql) before release. Refresh existing clients.

RentTracker is only for landlords and their managers. Apply [011_remove_tenant_links.sql](supabase/migrations/011_remove_tenant_links.sql) after 010, once an app version without the tenant request page is live. It removes the database function that page used. Then run [check-access.sql](supabase/check-access.sql). Links tenants received earlier stop working with that release. Requests they already sent stay in the list and can still be edited or completed.

Apply [009_expense_records.sql](supabase/migrations/009_expense_records.sql) after 008, once an app version that records expense history is live. Unlike earlier migrations, release the app first. Older clients don't send expense history, so their changes to an expense's amount or payment are rejected until they refresh. Then run [check-access.sql](supabase/check-access.sql). The migration makes voids final, requires a reason, keeps recorded history unchanged and requires a new event under the signed-in user's own ID when a total changes. Existing expenses need no conversion. The database doesn't check that an event describes the change correctly.

Push reminders for requests with a due date go out three days ahead, on the day, then 1, 3, 7 and every further 7 days late. Existing subscribers can enable **Request deadlines** under **Settings → Notifications**.

### Archive, delete and recover records

- Choose **Active** or **Archived** on Properties and Tenants. Each count shows the number of cards in that view. A property with an individually archived room can appear in both views. Archiving a property hides all its rooms. Restoring it preserves any separate room archives.
- Owners and managers can archive records once all current and upcoming agreements are ended or cancelled. The last occupied day still counts as occupied. Review unpaid charges, deposits and credits in the confirmation. They stay in the ledger. Restore archived records before renewing or extending an agreement into the present or future.
- For a mistaken future booking choose **Agreements → Actions → Cancel agreement** and enter a reason. First void any active transactions and cancel any linked bills. Cancelling a shared bill affects everyone on it. Cancelled bookings release the room and stop charges and reminders. Find them under **Filters → Agreement status → Cancelled**.
- Owners can delete unused properties, rooms and tenants. Any agreement history, including cancelled bookings, prevents deletion. Bills also protect a property. Deleting an unused property moves its rooms with it. Use **Undo** immediately after archiving or deleting. For later recovery open **Settings → Recycle bin** within 30 days. Restore a deleted parent property first. Rename a conflicting room before restoring its namesake.
- **Settings → Activity history** shows changes recorded by the app since this feature was installed. It and **Recycle bin** stay collapsed until you select them. Events refer to record IDs, so deleting a contact does not copy their details into the log. Shared managers have read access to the portfolio document, including its history and recycle bin data. Only the owner can move records into or out of the bin.

### Enable database protection and expiry

Apply [007_record_lifecycle.sql](supabase/migrations/007_record_lifecycle.sql) after the earlier migrations and before releasing the updated client. Refresh older sessions. The migration protects rental links and stored history, validates archive and cancellation changes, and restricts recycling and restoration to owners. The 30-day window starts at deletion. The daily Vercel job at 00:35 UTC removes expired snapshots from cloud portfolios and increments their revisions. Configure `CRON_SECRET`, `NEXT_PUBLIC_SUPABASE_URL` and the server-only `SUPABASE_SECRET_KEY` for `/api/cron/recycle-bin`. Monitor the job for unsuccessful responses. Local demo storage drops expired snapshots on load or save. Backups have their own retention schedule.

### Handover inventory

In **Add agreement**, find **Handover inventory** below **Utilities and bills**. Add, edit or remove items as needed. Enter a name and quantity for each item and optionally record condition, notes and up to three photos. Select **Review** to check the list before confirming.

- Set a standard list in **Edit room → Room inventory template**. Selecting that room for a new agreement opens the inventory and fills it from the template. **Reset to template** restores the room's saved list and **Clear all** empties the draft. Neither changes the template.
- Renewals start with the inventory of the agreement being renewed, or the room template if that agreement has no items. Photos and return checks stay with the original agreement.
- Without a template, a repeat rental offers **Use previous inventory** or **Start empty** if the most recent stay before move-in had a list. Otherwise, add items directly or leave the list empty.
- On the agreement card, expand **Handover inventory** to view photos or **Print handover** with spaces for signatures. In the actions menu, **Manage inventory** lets you add or correct items before the agreement ends and before return checks are recorded.
- In **End agreement**, mark the items you have inspected. Enter how many were returned and how many of those were damaged. Leave uninspected items unchecked. For agreements with an end date, use **Check returns** to finish or correct the inspection later. Clearing a check removes its return details on save.
- After move-out, **Settle deposit** shows missing, damaged and unchecked items. Enter any deduction yourself. You can use the inventory details as the reason and edit it before confirming.

Photos are compressed JPEG copies stored in the portfolio. Anyone with portfolio access can view them. Upload JPEG, PNG or WebP files up to 12 MB each. Keep originals separately if needed. Photo-heavy portfolios take more space to save and sync, especially in local browser storage.

## Private accounts

These setup steps are for a separate development checkout. This workspace's existing `.env.local` points to the selected production project. See [Production release](#production-release) before running any write tests.

1. [Create a Supabase development project](https://supabase.com/dashboard/new). In the SQL editor, apply [migrations 001 through 011](supabase/migrations) in numeric order once each. Run [check-access.sql](supabase/check-access.sql) to check permissions and the record protection triggers.
2. Copy .env.example to .env.local. Set NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY to the project URL and public anon or publishable key. Never use a service role key. Restart Next.js.
3. Enable email and password registration, email confirmations and password recovery. Set the development site URL to http://127.0.0.1:3000. Allow both http://127.0.0.1:3000/ and http://127.0.0.1:3000/reset-password as redirects. Use separate browser profiles to register two test accounts.
4. Run the [hosted isolation test](#hosted-isolation-test) before adding records. In the browser, create a property as A and confirm B cannot see it. Test sign-out, reset links and password changes.

Each account owns one JSONB portfolio. Database policies restrict access to the owner and accepted managers. Database checks enforce unique local IDs, record links and non-overlapping room agreements. Charges and allocations are derived from terms, bill shares and dated transactions. Owners and managers making direct database requests can bypass the app's financial validation. This is intended for small portfolios. Cloud writes compare revisions to prevent silently overwriting another session. Reload before retrying conflicts. Demo storage is independent and has no cloud sync.

### Property currencies and financial reports

New properties default to the currency of the last property you created. The dashboard and income reports share a separate display currency preference. Cloud users save these in their own Auth metadata. Local workspaces use browser storage. A manager's preferences are independent of the owner's. On the property form, selecting a country suggests a currency. The currency remains editable until the first agreement, bill, request or expense. Existing records without a code retain their USD values and gain explicit codes on the next normal save.

**Dashboard → Income & expenses → Convert totals to → Don’t convert** groups totals by currency. A card for each currency shows its net income and unpaid rent. Selecting one shows that currency in the totals, charts and breakdowns below, and the line under the cards names the properties that use it. **Payment history**, **View expenses**, **View overdue rent** and **View unpaid bills** open the matching records in that currency. CSV exports still include all matching currencies. Selecting a reporting currency consolidates totals and charts across properties and updates Dashboard. Filtering to one property, room or agreement uses original amounts. The ledger and payment allocations always use original units.

- Rent received uses each payment date. Expected and covered rent use the scheduled due date. Outstanding balances and future projections use the report cutoff. Advance credit is the amount left after payment allocation. Converted receipts and charge coverage can differ because the dates differ.
- For a single receipt, choose **Actual amount** to record a bank conversion or **Manual rate** to enter reporting units per one original unit. Use **Payment history → Details → Edit conversion** to change the override or restore **Automatic**. Each payment can hold one target currency override. Other targets use reference rates. Overrides are shared portfolio records.
- The rate details show source, dates and direction. Report CSVs retain original amounts and codes. Converted exports include the reporting amount, currency, rate, date and source. On the balances export, the converted amount corresponds to the outstanding column.
- Automatic conversions use [Frankfurter v2](https://frankfurter.dev/) blended daily reference rates with USD as the pivot. Each line rounds to the reporting currency's smallest unit. Both legs use the same date. The app can use an earlier published daily rate up to seven days back and flags that fallback. If a rate is unavailable, the report shows a warning and falls back to original amounts and exports. Reference conversions are estimates.

#### Exchange-rate setup

1. Apply [005_currency.sql](supabase/migrations/005_currency.sql) once on the intended Supabase project. It adds a server-only rate cache and a validation trigger without rewriting portfolio revisions.
2. Configure the existing server variables `SUPABASE_SECRET_KEY` and `CRON_SECRET` on Vercel. Keep both private. No Frankfurter key is required. The server sends only dates and currency codes to Frankfurter.
3. Deploy with [vercel.json](vercel.json). At 00:15 UTC the authenticated `/api/cron/rates` job requests the previous UTC day's rates in one batch. The first stored observation for each date and currency is retained. The app backfills missing historical dates on demand. Current UTC day rates are provisional and share an hourly Next.js cache. Local demos can fetch rates without a database and show when history is unsaved.
4. Verify a mixed-currency report and inspect the rate dates before relying on the converted values. Keep exported CSVs for fixed copies. A portfolio-only backup does not include the shared exchange-rate cache.

### Shared access

Keep email confirmation enabled in Supabase Auth. Invitations rely on verified addresses. Sharing applies to the entire portfolio, including future properties, tenant details and financial history. Managers can edit and export records. Only the owner can invite or revoke managers.

1. Open **Settings → Shared access**, enter the manager's email and select **Send invitation email**. You can invite a manager before adding your first property.
2. RentTracker emails new invitations in the owner’s language using the configured mail provider. Apply [004_invitation_mail.sql](supabase/migrations/004_invitation_mail.sql) and configure the provider, Supabase server credentials and RENTTRACKER_URL below. No cron job is needed for invitations. Each verified owner can trigger up to 10 emails per hour, including up to three per invitation within its first hour. Apply [012_resend_invitation.sql](supabase/migrations/012_resend_invitation.sql) after 011, once an app version that includes it is live. Before that, **Resend invitation email** can't send a second email. If delivery is unconfirmed or the limit is reached, tell the manager directly. Within seven days, they can sign in with that verified address and choose **Settings → Shared with me → Accept invitation → Open portfolio**. Use **Refresh** if Settings was already open.
3. **Return to my portfolio** or reload to switch back. The manager can **Leave** from their own Settings. The owner can remove a pending or expired invitation or **Revoke access**. Access follows the accepting account even if its email changes. The owner sees the original invitation address.

Revocation blocks subsequent database reads and writes. It cannot recall records already displayed or exported. To check a hosted setup, use two test accounts, confirm a shared edit appears after reloading as the owner, then revoke access and confirm the manager can no longer save or reopen the portfolio.

Run `node tests/live/sharing-browser.mjs` against a Supabase-configured local server on port 3000 to exercise sharing and account settings in Edge with mocked responses.

### Essential emails

**Reset password** sends a link through Supabase Auth. The confirmation screen allows another request after 60 seconds. Supabase enforces its own rate limits. The email button uses `{{ .ConfirmationURL }}` to verify the link and redirect to `/reset-password`. Legacy recovery links to the root also open this page. It uses a separate session in tab storage until the original access token expires. It never loads portfolios. After the password changes, the app requests global sign-out and prompts for a fresh sign-in. **Settings → Account → Change password** remains a separate signed-in flow.

Run `npm run test:recovery` in Edge against a local Supabase-configured build at `http://localhost:3000` or set `RENTTRACKER_TEST_URL`. The test intercepts Supabase requests and sends no email.

RentTracker has no daily email schedule. Legacy email preferences remain inactive and never opt anyone into Web Push.

Supabase Auth handles registration, password resets, email change confirmations and notices after password or email changes. **Settings → Account → Change email** requests confirmation in both inboxes. The final notice goes to the previous address. The [Auth configuration](scripts/production/supabase/config.toml) enables both security notifications and double confirmation. The shared header draws the house with inline CSS borders so it can render when remote images are disabled. The handwritten "by Jeremy" is a background picture served by the app, so deploy the app before applying the templates. Mail apps that block it show the plain logo. Review and apply the Supabase configuration as described in the release steps. Check [Supabase email template requirements](https://supabase.com/docs/guides/auth/auth-email-templates) and configure custom SMTP if required by your project.

Edit [account email copy](scripts/auth-emails.mjs) or the [shared email layout](app/api/mail.mjs), run `node scripts/auth-emails.mjs`, and commit the updated templates. Email bodies use the account language with English as the fallback. Supabase subjects are in English. Test with two controlled inboxes in an isolated project before release.

Run `node scripts/preview-emails.mjs` and open `scripts/email-preview.html` to review all six messages in each language without sending mail.

### Home Screen app and push notifications

For a verified account, choose **Settings → Notifications → Turn on reminders**. A manager does the same after opening a shared portfolio. Each portfolio has its own hour and switches on each device. On iPhone or iPad, use Safari → Share → Add to Home Screen, enable Open as Web App if available, then launch the icon and sign in. On Android, use the browser's install or Add to Home screen action. Grant permission from the app and use **Send test notification**. Adding the icon alone does not grant permission. Demos cannot subscribe.

Each device starts at 9 AM in its local time zone. Changing the hour or a switch saves immediately. One daily notification per portfolio groups what needs attention, and quiet days are skipped:

| Alert | Days |
| --- | --- |
| Rent, tenant bills, work requests and unpaid supplier invoices with a due date | 3 days ahead, on the day, 1, 3 and 7 days late, then weekly |
| Agreement ending | 30 and 7 days ahead |
| Move-in or move-out | The day before |
| Missing deposit | Move-in day, 3 and 7 days later, then weekly |
| Deposit to return | 1, 7 and 14 days after move-out |
| Previous month's income | The first of the month, landlord only |
| Weekly summary | Mondays, landlord only, off by default |

Some alerts arrive as soon as the other person saves. The landlord hears when a manager records a payment, and when a manager voids one, refunds rent, or returns, deducts or applies a deposit. A manager hears when the landlord adds a request that isn't already done. Nobody is told about their own changes.

Names and amounts are hidden by default. A shared portfolio's alert says so in its title, or names the landlord's email when details are shown, and opens that portfolio. Enabled amounts stay in the original currencies. Topics added in an update stay off on devices that were already set up. An alert waits up to 12 hours for a device that is offline. On supported platforms, the badge counts overdue charges in your own portfolio and updates on a visible push or when that portfolio changes. Changes on another device may require reopening the portfolio. Sign-out removes this device's subscription for every portfolio. Leaving a shared portfolio or losing access ends its alerts immediately.

#### Enable delivery on a deployment

1. Apply [006_web_push.sql](supabase/migrations/006_web_push.sql) after migrations 001–005 and [010_manager_push.sql](supabase/migrations/010_manager_push.sql) after 006, before releasing an app version that offers alerts to managers. Existing devices keep their settings. Push endpoints and preferences are server-only, outside portfolios and the existing logical portfolio backups. After a restore without device records, users should enable reminders again.
2. Run `npx web-push generate-vapid-keys` once in a private terminal. Store the pair as `VAPID_PUBLIC_KEY` and `VAPID_PRIVATE_KEY` in the deployment environment. Set `VAPID_SUBJECT` to a valid contact such as `mailto:admin@example.org`. Keep the pair stable across releases. Only the public key reaches the browser. The server also needs `SUPABASE_SECRET_KEY` and `CRON_SECRET`. Deploy over HTTPS.
3. Enable Supabase Cron and pg_net. In Vault create `renttracker_push_url` containing the full HTTPS URL ending in `/api/cron/push` and `renttracker_cron_secret` containing the same value as `CRON_SECRET`. Run [schedule-push.sql](scripts/schedule-push.sql) once. Alternatively have a scheduler GET that endpoint with `Authorization: Bearer <CRON_SECRET>` every 15 minutes. Only use one scheduler. The Vercel exchange-rate schedule stays unchanged.
4. Test with a controlled account on a development deployment. Confirm a test notification appears while the app is closed. Set the hour to the next local hour with a charge due today. Check delivery and the tap destination, then record the balance and check the badge. Check cron HTTP responses for failures. The dispatcher retries transient failures within the selected hour, skips claimed deliveries and removes subscriptions on 404 or 410. The app requests the immediate alerts after a successful save, with queued alerts retried by cron. Repeat with a manager account to check an alert for a shared portfolio and that it opens that portfolio.

Run `npm test` for local scheduling, database and delivery tests. Run `node tests/live/push-browser.mjs` against a local Supabase-configured build in Edge. The browser test simulates push and cloud responses. It sends no real notifications.

#### Manager invitation delivery

Apply migrations 004 and 012 and set the server variables below. Choose Gmail or Resend. Gmail takes precedence when either Gmail variable is set. Keep secrets out of source control and never use a `NEXT_PUBLIC_` prefix for them.

| Variable | Value |
| --- | --- |
| `SUPABASE_SECRET_KEY` | A dedicated [Supabase backend secret](https://supabase.com/docs/guides/getting-started/api-keys) for the same project as the public URL. This key bypasses row security. |
| `RENTTRACKER_URL` | The HTTPS dashboard URL for the invitation. Production uses `https://renttrackerbyjeremy.vercel.app`. |
| `GMAIL_USER` | Gmail option. Dedicated sender address ending in @gmail.com. |
| `GMAIL_APP_PASSWORD` | Gmail option. A 16-character [Google app password](https://myaccount.google.com/apppasswords). Spaces are stripped. |
| `RESEND_API_KEY` | Resend option. A sending key for a [verified domain](https://resend.com/docs/dashboard/domains/introduction). |
| `REMINDER_FROM` | Resend option. Existing variable for the invitation sender, for example `RentTracker <accounts@example.org>`. |

## First-release decisions

- Open landlord registration. Amounts use integer minor units in the property currency. Dates follow the browser's local calendar. Move-in and move-out are inclusive. A room can be rented again the following day.
- Coverage starts at move-in. The first due date is explicit and takes priority over the advance or arrears label. Weekly and fortnightly periods span 7 and 14 days. Monthly and quarterly coverage and due dates use independent anchors, clamping missing dates to month end and returning to the anchor when possible.
- Changes start a new schedule on their effective date. The previous period ends the day before. Short periods cost the full rate times occupied days divided by scheduled days, rounded to the nearest minor unit. End agreement permits a final override. Voiding a targeted payment may be necessary before shortening a paid term.
- The default schedule looks ahead one year. A later report end extends the projection. Rent payments can target one charge or automatically cover oldest dues including projected charges. Remaining funds appear as advance credit. Extending the projection can allocate that credit. **Payments → Refund credit** records credit you returned to the tenant. It lowers rent received on the refund date and can't exceed the credit. Voids preserve the original entry and reason. Payment dates cannot be in the future.
- Agreements ending within 30 days show their end date and days left as the status, for example **Ends Jan 20, 2027 · 21 days left**, and remain in Active and Occupied until move-out. Renew agreement is available for dated agreements and starts a separate agreement the following day by default. Review the copied terms and dates. The original deposit stays on the previous agreement.
- Shared bills include selected overlapping agreements only. Equal splits assign leftover minor units in selection-list order. Occupancy days splits the amount in proportion to each participant’s days in the period, including both endpoints, and allocates leftover minor units to the largest fractional shares. Manual shares allow custom amounts. Custom bills use a single shared arrangement category and individual bill names.
- Bills filter by due date. Each bill includes its linked payment history across dates. With a tenant, room or agreement selected, status and collection figures describe the matching shares. Overdue takes precedence over partially paid. **All unpaid** covers every bill with something left to pay. Void linked payments or deposit applications before editing or cancelling. Cancelled bills retain their reason under the Cancelled filter and no longer generate charges. Duplicate bill copies the bill forward one month for review. A new bill asks whether you paid the provider and records that invoice as a linked expense. Bills without one offer **Record provider expense** or **No provider invoice**.
- **Overview → Unpaid bills** counts bills due by today and says how many are overdue or due today. The amount is red when any bill is overdue. Bills due later appear separately under it.
- **Overview → Needs attention** counts overdue requests, requests due soon, supplier invoices you haven't paid, tenant shares to bill and repeating expenses to record, then all open requests. Counts of zero are hidden, and so is the row when there is nothing to do. A request is overdue when its work or a payment for it is late, even after the work is done. Bills that tenants owe are otherwise under **Unpaid bills**. Choose a count to open the matching records.
- Deposit receipts, returns, deductions and applications have their own balance. Applications reduce a selected charge. **Rent received** counts direct rent receipts. **Rent covered** counts amounts applied to scheduled rent, including advance payments and deposit applications.
- Deposit balances always show current holdings. Date filters apply to Transaction history. After move-out, use Manage deposit to apply funds to charges first. Settle deposit records any deduction and the return of the remaining balance together, dated today. It does not transfer money.
- **Dashboard** opens on **Overview**. The property selector applies to both tabs. **Income & expenses** defaults to **This month**. Switching to **Overview** keeps your financial filters for later and shows live activity for the selected property.
- **Income & expenses** shows rent received, deposits kept, expenses you paid, what tenants paid back and net income, then compares them by property and month. **Paid back by tenants** is what they paid on bills, on the date received, so it can fall in a later month than the expense. Payments on bills marked **No provider invoice** repay nothing and appear as **Other income**. The button below it shows how many bills are unpaid and what is still owed, then opens them in **Bills**. It counts every bill due by today, including partly paid bills and ones from before the selected period. When converted totals have no rate for today, it leaves out the amount. Deposits kept are deductions and deposit applied to charges, on the date recorded. Deposits received, returned or still held aren't income. Expenses count on their payment date when you paid them. A room, tenant or agreement filter includes only expenses linked to it. A notice counts collected bills without a provider expense, because they make net income look too high. The amounts read as a sum beside **Rent collection**, one currency at a time.
- **Rent collection** shows rent due through the cutoff, the unpaid part, collection rate and the percentage change in receipts. Collection rate divides the covered portion of that rent by the total due, including advance payments and applied deposits. Rent due later in the period is listed as upcoming and doesn't lower the rate. **View overdue rent** opens **Payments** with the rent from the same period that is still unpaid after its due date. It leaves out rent due today, which still counts as unpaid, and is hidden when nothing is overdue. A single month shows cumulative receipts by day. Longer periods show monthly receipts. The comparison uses the preceding full month for **This month**, the preceding equivalent calendar months for other full months, or the preceding equal number of days for custom periods. While a period is in progress, it compares the same days of the previous one, such as December 1–5 with November 1–5. The percentage is left out when no rent was received in that period. Rent received goes by payment date and rent covered by due date, so a note explains when they differ.
- In **Income & expenses**, Period filters transactions by receipt date and charges by due date. Last 12 months includes the current month through today and the preceding 11 calendar months.
- Open **Filters → Advanced filters → Include payments through** to change the payment cutoff. It defaults to the earlier of today and the period end. Changing the period resets it. The cutoff applies to receipts and payments applied to charges, including advances from before the period. The **Rent expected vs. covered** chart can include future dues. Collection rate doesn't. The outstanding balances CSV includes only unpaid rent and bills due by the cutoff.
- Historical reports use current agreement and bill records and treat voids as corrections for all dates. Transaction CSVs include void reasons and transaction types. Exclude voided rows from totals. The outstanding balances CSV lists each unpaid charge. Under **Rent received**, **Payment history** opens the matching receipts.

## Verification

```sh
npm test
npm run build
npm run test:browser
npm run test:handover-browser
npm run test:currency-browser
```

The browser test requires Edge and the unconfigured demo server running on port 3000. It uses a fresh browser context. Unit tests include an embedded PostgreSQL instance with stubbed Supabase Auth identities. These checks do not exercise hosted email delivery or production permissions.

### Hosted isolation test

Complete [Private accounts](#private-accounts) steps 1–3 with two confirmed, empty test accounts. Put their credentials in the Git-ignored `.env.isolation.local` file in the project root. Keep the project URL and [publishable key](https://supabase.com/docs/guides/getting-started/api-keys) in `.env.local`.

```dotenv
TEST_A_EMAIL=
TEST_A_PASSWORD=
TEST_B_EMAIL=
TEST_B_PASSWORD=
```

Run `npm run test:isolation` with Node 22.9 or newer. The test signs in twice, saves a different property for each owner and checks that each session sees only its own portfolio. Direct reads and updates targeting the other owner must return zero rows in both directions. The test rechecks both portfolios, clears its sample properties and signs out. Empty portfolio rows and their revision numbers remain. Use disposable accounts on a development project.

## Production release

The selected production database is the project referenced by this workspace's `.env.local`. Treat it as production from now on. Use a different database for previews and development. Never upload local environment files or test passwords.

1. Confirm a recovery point before schema changes. In Supabase SQL Editor check which [migrations](supabase/migrations) are already present. Apply missing migrations in numeric order once. Apply 009 and 011 after deploying the app in step 3. Run [check-access.sql](supabase/check-access.sql) as postgres. This checks RLS flags, policy names and roles, and selected grants. Review policy predicates against the migrations too.
2. With two unrelated test owners that already have portfolio rows, run the following in PowerShell. The read-only mode signs in, checks each owner against the other's ID, probes table availability and anonymous permissions, then signs out. Use the write test only on empty disposable accounts.

   ```powershell
   $env:ISOLATION_READ_ONLY = "1"
   npm.cmd run test:isolation
   Remove-Item Env:ISOLATION_READ_ONLY
   ```

3. The [Vercel project](https://vercel.com/jeremytran188s-projects/rent-tracker) tracks the `master` branch. For a manual release, run `vercel link --scope jeremytran188s-projects --project rent-tracker` from a clean checkout, then `vercel deploy --prod --verify`. Production uses `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY`. Rebuild after changing either value. Leave optional delivery disabled until its separate setup is complete.
4. In [Supabase Auth URL Configuration](https://supabase.com/docs/guides/auth/redirect-urls), set Site URL to `https://renttrackerbyjeremy.vercel.app` and allow both the exact root URL and `https://renttrackerbyjeremy.vercel.app/reset-password`. Keep email confirmation enabled. After deploying the app and applying the Auth configuration and templates, verify registration and recovery with a disposable test account. Confirm the recovery email opens the password form, changing the password requires a fresh sign-in, and reusing the link offers another request. Update the Site URL whenever the app's domain changes. Otherwise registration, Google and Microsoft return to the old domain and lose the invitation link.

The [production Auth configuration](scripts/production/supabase/config.toml) targets Supabase CLI 3.8.0. Inspect `supabase config diff --workdir scripts/production --remote=onvhriqsglthlzmtpuqd` before using `config push` with the same flags. Preserve any other required production redirects. Recheck the diff after applying.

### Google and Microsoft sign-in

**Continue with Google** and **Continue with Microsoft** on the sign-in and register forms use the Google and Azure providers in Supabase Auth. Turn both providers on before you deploy the buttons. Until then, they open a Supabase error page.

Both providers return to `https://<project-ref>.supabase.co/auth/v1/callback`. Production uses `https://onvhriqsglthlzmtpuqd.supabase.co/auth/v1/callback`.

For Google:

1. In [Google Auth Platform](https://console.cloud.google.com/auth/clients), set up the consent screen for external users with the `email`, `profile` and `openid` scopes, then publish it. Only listed test users can sign in while it is in testing.
2. Create an OAuth client of type **Web application**. Add the callback address under **Authorized redirect URIs**.
3. In Supabase, open **Authentication → Sign In / Providers → Google**, enable it and save the client ID and secret.

For Microsoft:

1. Registering an app needs an Entra directory. A personal Microsoft account without one gets “Selected user account does not exist in tenant 'Microsoft Services'”. [Create an Azure account](https://azure.microsoft.com/en-us/pricing/purchase-options/azure-account) with it first. Then in [Microsoft Entra](https://entra.microsoft.com), open **App registrations** and register an app. Under supported account types, choose **Any Entra ID Tenant + Personal Microsoft accounts**, so Outlook.com and work accounts can both sign in. Add the callback address as a **Web** redirect URI.
2. Under **Certificates & secrets**, create a client secret and copy its **Value**, not its ID. Secrets expire. Set a reminder to replace it in Supabase before then, or Microsoft sign-in stops working.
3. In the app's **Manifest**, add the `xms_edov` and `email` optional claims shown in the [Supabase guide](https://supabase.com/docs/guides/auth/social-login/auth-azure). They tell Supabase whether Microsoft verified the email address. If it didn't and the address is new, Supabase emails a confirmation link and the app asks the person to check their email. If the address already has an account, Supabase sends nothing and the app tells them to use their password or **Reset password**. That attempt also leaves a user without an email under **Authentication → Users**. Delete it once the claims are in place, or that Microsoft account stays tied to it.
4. In Supabase, open **Authentication → Sign In / Providers → Azure**, enable it and save the application (client) ID and the secret value. Set the Azure Tenant URL to `https://login.microsoftonline.com/common`.

To use `config push` instead of the Supabase dashboard, set `SUPABASE_AUTH_GOOGLE_CLIENT_ID`, `SUPABASE_AUTH_GOOGLE_SECRET`, `SUPABASE_AUTH_AZURE_CLIENT_ID` and `SUPABASE_AUTH_AZURE_SECRET` in your shell first. Never commit the secrets or add them to the app's environment.

To try either on another address, such as http://localhost:3000, add that address followed by `/**` to the redirect URLs in Supabase. Otherwise Supabase returns to the Site URL.

Supabase links a Google or Microsoft account to an existing RentTracker account with the same verified email, so the portfolio stays the same. If the existing account never confirmed its email, linking removes its old password. Invitations work when the account uses the invited address. An account created this way has no password until its owner sets one with **Settings → Account → Change password** or **Reset password**. With a Supabase-configured build running, `npm run test:providers` checks both flows with the providers and Supabase mocked.

### Live browser check

Use a fresh disposable mailbox you control. Put `RENTTRACKER_TEST_URL` (canonical HTTPS origin without trailing slash), `RELEASE_EMAIL` and `RELEASE_PASSWORD` in ignored `.env.release.local`. With Edge installed, run these separately.

```sh
node --env-file=.env.local --env-file=.env.release.local tests/live/release.mjs register
# Open the email, check the destination and confirm the account before continuing.
node --env-file=.env.local --env-file=.env.release.local tests/live/release.mjs confirm
node --env-file=.env.local --env-file=.env.release.local tests/live/release.mjs workflow
```

The workflow signs in, checks for an empty dashboard, saves a whole property, tenant, agreement and $520 payment, reloads, verifies Dashboard income and payment history, and signs out. It leaves the sample records for inspection. Remove only the disposable user after review. For a local rehearsal, run `npm run build`, `npm start -- -H 127.0.0.1 -p 3219` and in another terminal `node tests/live/release.mjs mock`.

### Backup and restore

On 26 December 2026 the Windows task **RentTracker - Daily encrypted backup** completed a production snapshot and an isolated restore check. It checks every hour under the signed-in Windows user and passes `-MinHoursSinceLast 23`, so it takes a new snapshot only when the last verified one is at least 23 hours old. After the PC has been off, the next hourly check takes the backup. Windows' own catch-up setting stays on but has skipped runs, so don't rely on it alone. The task depends on this checkout, Node dependencies, a signed-in Supabase CLI and the Windows profile. Check Task Scheduler for a last result of 0 and confirm the newest `.dpapi` file is less than 24 hours old. A result of 0 can also mean the check skipped a recent backup. A new snapshot that fails its restore check is renamed to `.dpapi.unverified` and the next check tries again. The task keeps each snapshot until manually archived or removed.

Supabase listed no physical recovery points at setup and point-in-time recovery was disabled. The Windows task covers the three application tables and identity links. It cannot recover authentication credentials or survive loss of the Windows profile by itself. The off-site procedure below still needs a separate host and storage.

For a supplemental Windows copy after migrations 001–003, run `powershell.exe -NoProfile -ExecutionPolicy RemoteSigned -File scripts/backup.ps1` with Supabase CLI 3.8.0 on PATH, or pass `-Supabase` with its full path. The script reads a single snapshot of the three application tables and Auth identity links. It encrypts the file with Windows DPAPI under `%LOCALAPPDATA%\RentTracker\Backups\onvhriqsglthlzmtpuqd`, decrypts it, restores it into an isolated in-memory database and compares the rows. Recheck an existing snapshot with `-VerifyFile PATH`. Keep the Windows user profile available for decryption. This copy excludes passwords and sessions and requires a separate Auth recovery source. A failed check requires investigation before relying on that file.

- Check [Supabase backups](https://supabase.com/docs/guides/platform/backups) for the latest successful recovery point and actual retention. Target a maximum of 24 hours of data loss. Alert on a failed job or missing daily copy.
- For a supplemental encrypted copy, install a compatible PostgreSQL client and age on a trusted Linux host. Configure libpq with PGHOST, PGPORT, PGUSER, PGDATABASE, the trusted root certificate and a protected password file. Use a database account able to read all rows in public and auth. Set AGE_RECIPIENT to an age public key and BACKUP_DIR to a restricted directory supporting hard links. Store the private key separately.
- Schedule `bash /path/to/scripts/backup.sh` daily with those settings. Replicate completed `*.dump.age` files to restricted off-site storage and verify retention. This exports public and auth, including sensitive identities. Keep provider settings and roles separately. The export supplements managed recovery.
- Before launch and quarterly, restore a managed backup into an isolated environment with email and cron disabled. For the logical copy, use `age -d -i KEYFILE BACKUP.dump.age | pg_restore --list` to inspect the archive first. Provision matching roles, extensions and an empty compatible database, then pipe decryption into `pg_restore --exit-on-error --single-transaction --dbname=DRILL_DATABASE`. Never target production or overlay an existing Auth schema.
- Compare user IDs, manager links, reminder preferences, portfolio revisions, record counts and payment totals to the recovery point. Run the SQL audit and two-account checks there. Record restore duration and failures before considering a cutover. The embedded restore in `npm test` uses synthetic identities and a PGlite snapshot only.

## Launch checklist

- Complete the production release, access checks and recovery drill above. Verify the full workflow on desktop and a physical phone.
- Invite testers only after confirming privacy and recovery. Collect feedback on adding a property, creating an agreement and recording payment.

