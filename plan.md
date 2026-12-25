# Rental Management Web App: Development Plan

## Progress

**91 of 99 first-release activities complete.** Two-account isolation passed on the hosted Supabase development project. Production verification and launch remain pending. Later improvements are excluded from this count.

## Project goal

Build a responsive website for landlords to manage multiple properties and rooms on phones and computers. Each landlord has a private account. The first version records payments manually; it does not process payments online. Tenants do not need accounts.

## Suggested technology

- **Frontend:** Next.js, React and Tailwind CSS.
- **Authentication and database:** Supabase Auth and PostgreSQL.
- **Hosting:** Vercel.
- **Version control:** Git and GitHub.

## First login

When a landlord opens an empty dashboard, **Welcome to RentTracker** offers three choices.

| Choice | What happens |
| --- | --- |
| **Set up my properties** | Opens Properties. Add one or more properties and rooms. Rooms can stay vacant until a tenant moves in. |
| **Set up my first rental** | Guides the landlord through adding a property, room, tenant and agreement. Confirming the agreement generates the rent schedule and opens the agreement details. |
| **Explore with demo data** | Opens a temporary dashboard with sample rentals, payments and bills. Exit demo or refresh to discard changes and return to the landlord’s workspace. |

After the landlord saves a property, the dashboard shows the next unfinished rental step. They can keep adding vacant rooms in Properties. Once they save an agreement, the dashboard shows balances and occupancy.

## Typical workflow

1. A landlord signs up and logs in.
2. They create a property with one automatic whole-property unit or add several named rooms.
3. They choose Rent out and select or create a tenant. They can also start in Tenants and choose Save and assign room.
4. They check availability for the requested dates, set rent, deposit and bill arrangements, then confirm the agreement after reviewing its schedule.
5. They can record a deposit and first rent payment immediately. Later transactions are available in Payments and Deposits.
6. The dashboard shows upcoming and outstanding charges, vacant rooms and recent payments.

## Phase 1: Confirm requirements

- [x] Support separate landlord accounts with private data.
- [x] Decide whether registration is open or invitation-only.
- [x] Support multiple properties and rooms per landlord.
- [x] Support weekly, fortnightly, monthly and every-three-months rent.
- [x] Specify first due date, period covered and whether rent is paid in advance.
- [x] Support full, partial and advance payments.
- [x] Record move-in and move-out dates.
- [x] Support bills included in rent or shared among selected tenants.
- [x] Record deposits separately from rent and bills.
- [x] Define how partial rental periods and monthly dates that do not exist in a month are handled.

**Done when:** The first-release rules and outstanding product decisions are documented.

## Phase 2: Design screens

- [x] Sketch sign-up, login, password reset and account settings.
- [x] Offer property setup, guided rental setup and an isolated demo on the empty dashboard. Verified all three paths in local Edge tests, including mobile layout, vacant rooms and demo isolation.
- [x] Design a dashboard for rent and bills due, overdue balances, recent payments, vacant rooms and agreements ending soon.
- [x] Design property and room lists, including occupancy and history.
- [x] Design tenant and agreement forms.
- [x] Design rent payment, bill allocation and deposit screens.
- [x] Design mobile layouts and larger desktop views.
- [x] Review key workflows for clarity and accessibility. *Reviewed first-rental setup, navigation, filters, schedules, payments and corrections in desktop and mobile Edge viewports, including keyboard focus and dialog controls.*

**Done when:** Each primary workflow has a simple mobile and desktop design.

## Phase 3: Project setup

- [x] Create a GitHub repository and Next.js project. *Next.js and local Git are ready. The GitHub repository is connected as `origin`.*
- [x] Configure Tailwind CSS and the project structure.
- [x] Add a README with local setup instructions.
- [x] Create a Supabase development project and connect it to the app. *The local app signed in to hosted Supabase and loaded both test accounts' portfolios.*
- [x] Store secrets in environment variables; do not commit them.
- [x] Store database changes as migrations.
- [ ] Prepare separate development and production environments before launch.

**Done when:** The app runs locally and connects to the development database.

## Phase 4: Accounts and privacy

- [x] Implement sign-up, login, logout and password reset.
- [x] Protect pages requiring authentication.
- [x] Associate properties and related records with their landlord account.
- [x] Enforce ownership with database access policies, including related records.
- [x] Verify that a landlord cannot access another account by changing an ID or sending a direct request.
- [x] Test account isolation with two accounts. *Two distinct Supabase users signed in through separate Edge sessions. Each loaded only their own portfolio.*

**Done when:** Two users can log in and each can access only their own records and portfolios explicitly shared with them.

## Phase 5: Properties, rooms and tenants

- [x] Add and edit property name and address.
- [x] Add multiple named rooms to each property.
- [x] Show whether each room is occupied or vacant.
- [x] Archive properties and rooms without losing history.
- [x] Show portfolio and property occupancy, current rent, upcoming move-ins and agreements ending within 30 days.
- [x] Search by property, address, room or tenant and filter by property and room status. Hide archived records by default.
- [x] Collapse property cards, open agreements from room rows and start a rental with the property and room preselected.
- [x] Group secondary actions in menus, confirm archiving and allow restoration from the Archived filter.
- [x] Add and edit tenant names and contact details.
- [x] Search tenants by name, phone, email, property or room. Filter by property, tenant status and balance.
- [x] Show rooms, agreement status, amounts due through today and overdue balances. Keep View and the actions menu aligned below contact details on mobile.
- [x] Show contacts, agreements, recent payments and deposit activity in tenant details. Allow archiving and restoration without deleting history.
- [x] Show each room's current and previous agreements.
- [x] Preserve tenant history after move-out.

**Done when:** A landlord can set up properties, rooms and tenants.

## Phase 6: Agreements and rent schedules

### Agreements

- [x] Select a tenant, property and room.
- [x] Record move-in and optional move-out dates.
- [x] Record rent amount, frequency, first due date and first period covered.
- [x] Record whether rent is paid in advance.
- [x] Record bill arrangements and deposit requirements.
- [x] Prevent overlapping active agreements for one room in the first version.
- [x] End an agreement while preserving history.

### Rent schedule

- [x] Generate weekly charges at seven-day intervals and fortnightly charges at 14-day intervals.
- [x] Generate monthly and three-monthly charges using calendar months.
- [x] Define and apply a consistent month-end rule for dates such as the 31st.
- [x] Show each charge's amount, due date and covered period.
- [x] Prevent duplicate generated charges.
- [x] Handle agreement end dates and partial final periods; show the calculation and allow manual adjustment.
- [x] Allow rent or frequency changes from an effective date, preserving past charges.
- [x] Preview changes to future charges before confirmation.

**Done when:** All frequencies generate correct schedules, including month-end and move-out cases.

## Phase 7: Rent payments

A charge represents an amount owed; a payment represents money received. Allocate payments to charges so partial and advance payments remain understandable.

- [x] Record payment amount, date, method and optional note.
- [x] Allocate a payment to one or more rent charges.
- [x] Show any unallocated advance credit.
- [x] Calculate the outstanding amount for each charge.
- [x] Show upcoming, due, overdue and paid statuses, with a partially paid indicator where relevant.
- [x] Allow mistaken entries to be corrected with a clear history.
- [x] Display a tenant's rent payment history and balance.

**Example:** A $520 charge with a $300 payment has $220 outstanding. A subsequent $740 payment can cover that $220 and a $520 future charge.

**Done when:** Full, partial and advance payments calculate correctly.

## Phase 8: Shared bills

- [x] Set Wi-Fi, electricity, gas, water and custom bill types as included, shared or not applicable per agreement.
- [x] Create a bill with property, type, amount, billing period and due date.
- [x] Select participating tenants.
- [x] Split the bill equally or enter shares manually.
- [x] Review allocations and validate that shares add up to the bill total.
- [x] Create a separate charge for each tenant's share.
- [x] Record payments and outstanding balances for each share.
- [x] Allow manual adjustment when tenants move in or out during the billing period.

**Example:** A $180 electricity bill split equally between three tenants creates a $60 charge for each.

**Done when:** The landlord can allocate a shared bill and track payments for every share.

## Phase 9: Deposits

- [x] Record the deposit type, amount required and amounts received.
- [x] Record dates, payment methods, where held or lodged, and reference number if applicable.
- [x] Keep deposit transactions and balances separate from rent and bills.
- [x] Record returned amounts and dates.
- [x] Record deductions with amounts and reasons.
- [x] Show the remaining deposit balance and transaction history.
- [x] Explicitly record any deposit amount applied to an outstanding charge.

**Done when:** A deposit can be tracked from receipt to return or deduction.

## Phase 10: Dashboard, reports and export

- [x] Show overdue rent, rent due today through the following six days, all unpaid bill shares and month-to-date rent collected. Exclude voids and deposit applications from rent collected.
- [x] Filter the entire dashboard by property and open the corresponding payment records.
- [x] Filter the payment overview by overdue, due today or upcoming charges. Show days late, partial payments and the full count when the list is truncated.
- [x] Link to individual vacant rooms and prefill new agreements. Sort agreements ending within 30 days by end date.
- [x] Use a two-by-two summary on mobile and show occupancy and ending agreements before recent payments.
- [x] Show recent payments, vacant rooms and agreements ending soon.
- [x] Align payment methods and dates across Recent payments rows, keep amounts right-aligned, and stack payment details below tenant names on mobile.
- [x] Link dashboard items to their relevant records.
- [x] Filter records by property, room, tenant and date.
- [x] View rent received and outstanding balances over a selected period.
- [x] Export payment records to CSV, including property, tenant, date, amount and payment type.

**Done when:** A landlord can identify outstanding amounts and export records.

## Phase 11: Testing and launch

### Functional and privacy testing

- [x] Test multiple properties and rooms.
- [x] Test all four rent frequencies and month-end dates.
- [x] Test move-out during a rental period.
- [x] Test partial and advance payments and allocation to multiple charges.
- [x] Test equal and manual bill splits.
- [x] Test deposit receipt, deduction and return.
- [x] Test agreement changes without changing historical charges.
- [x] Test account isolation with two accounts and direct requests. *`npm run test:isolation` passed against hosted Supabase. Direct reads and updates targeting the other owner returned zero rows in both directions. Both portfolios remained unchanged until cleanup.*

### Usability and deployment

- [ ] Test on a phone and computer. *Desktop Edge and a 375-pixel viewport passed. Physical phone testing remains.*
- [ ] Ask a friend to add a property and record a payment; fix confusing steps.
- [ ] Deploy the app and configure production environment variables and authentication URLs. *Local production build passed. Existing Supabase project selected. Vercel project and Auth URLs pending. See [release steps](README.md#production-release).*
- [ ] Confirm production database access policies are enabled. *Two hosted owners could read their own portfolios and neither could read the other's. Anonymous portfolio reads denied. API returned PGRST205 for portfolio_managers and email_reminders. Check migrations 002–003 and run [SQL audit](supabase/check-access.sql).*
- [ ] Set up a backup and recovery approach. *[Backup script](scripts/backup.sh) prepared. Synthetic PGlite restore passed. Scheduled encrypted backups and an isolated production restore remain unverified.*
- [ ] Test sign-up, login and main workflows on the live site. *Hosted login, reload and logout passed locally. [Release test](README.md#live-browser-check) passed with mocked services. Live confirmation and workflow still pending.*
- [ ] Invite a small number of friends to test and provide feedback.

## Suggested data model

| Table | Purpose |
| --- | --- |
| `properties` | Properties belonging to landlord accounts |
| `rooms` | Rooms within properties |
| `tenants` | Tenant contact information |
| `agreements` | Rental terms, tenant, room and dates |
| `rent_terms` | Rent amounts and frequencies over time |
| `charges` | Individual rent and bill amounts owed |
| `payments` | Money received |
| `payment_allocations` | Links payments to charges |
| `bills` | Shared bill totals and billing periods |
| `deposit_transactions` | Deposit amounts received, returned or deducted |

Store money in fixed-precision decimal or integer minor units, not floating-point values. Keep ownership and relationships enforceable at the database level.

## Later improvements

- [x] Email or push reminders. *Verified owners can opt in to daily email summaries of unpaid rent, bills and agreements ending soon. Embedded PostgreSQL, mocked delivery and Edge checks passed. Hosted migration 003, delivery configuration and live verification remain pending. See [setup](README.md#optional-email-reminders).*
- [x] Automatic bill splitting based on occupancy dates.
- [ ] Tenant accounts for viewing balances and payment history.
- [ ] Receipt and contract uploads.
- [ ] Online payments and bank transaction matching.
- [x] Shared access for another property manager. *Settings supports in-app invitations, full-portfolio editing, switching and revocation. Embedded PostgreSQL and mocked Edge checks passed. Hosted migration 002 and verification remain pending.*
- [x] Add Reports charts for expected vs. collected rent, monthly rent received, outstanding balances by tenant, room occupancy and income by property.
- [ ] Additional reports.

## Recommended first milestone

Complete accounts, properties, rooms, agreements, rent charges and payment recording. Then add deposits and shared bills, polish the dashboard, and invite friends to test.
