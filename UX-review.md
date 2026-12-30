# RentTracker usability review

Reviewed December 26, 2026. The examples use a fresh demo unless stated otherwise. Dollar amounts and dates reflect that day's sample data.

## Follow-up

The four priority fixes and nine cleanup items below have been implemented. The findings describe the original behavior. The updated browser tests cover the receipt and reporting links, occupancy counts, guided setup, mobile payment actions, bill summaries and language switching.

Two details matter when checking existing records. The unpaid-charge link opens current balances for the selected tenant and due dates. Older rooms named “Whole property” keep their saved names because those records do not distinguish generated labels from names entered manually.

## Original priority findings

### 1. A just-recorded payment can look missing

From Dashboard, open **Overdue rent**, record Maya Chen’s $520 with today’s date, then open **Payment history**. The success message appears, but history still shows six transactions. **Clear filters** reveals the seventh, including the new $520 receipt.
`
The date limit through yesterday makes sense for overdue charges. Switching tabs applies it to receipt dates too. This could prompt someone to record the same payment twice.

**Suggested change.** Give Charges and Payment history separate date filters. Preserve the property, tenant and agreement. Add **View receipt** to the save confirmation and ensure it reveals the saved entry.

**Check.** Record overdue rent today, open history, and verify the new receipt appears once without clearing filters.

### 2. The same time label covers different days

On December 26, Dashboard’s **Rent due soon** covers Dec 26–Jan 1. Payments’ **Next 7 days** covers Dec 27–Jan 2. Payments also includes bills unless filtered to rent. Following **Overdue rent** from Dashboard adds another complication. **Due today** then shows $0 even though opening Payments directly shows $480.

**Suggested change.** Use **Due today** and **Next 7 days** consistently. For a combined period, show the actual dates. Open overdue rent using the existing Overdue and Unpaid rent selections so choosing Due today replaces the previous time window.

**Check.** Compare rent-only results on both screens with charges due today, six days ahead and seven days ahead. Select Due today after Overdue and verify the $480 appears.

### 3. Reports loses the selected tenant

Open **Reports → Outstanding → Maya Chen**. The panel shows one unpaid $520 charge. **View charges & current balances** below it opens 148 rows for everyone, starting with paid charges and extending a year into the future. The tenant selection only expands the chart detail. The guided demo also offers **Open payment history**, which disappears in normal Reports.

**Suggested change.** Put **View Maya’s unpaid charges** inside her detail panel and preserve the tenant and period. Label the general link **View all matching charges**. Offer **Payment history** beside Rent received in normal Reports, using the selected filters.

### 4. Occupied rooms disappear when filtered

Properties counts six occupied rooms. Selecting **Occupied** returns five. Amelia Park’s room is counted as occupied but is listed only under **Ending soon**. The same tenancy appears as Active in Tenants and drops out of the Active filter in Agreements.

**Suggested change.** Include ending-soon rentals in Occupied and Active. Keep **Ending soon** as a badge and a narrower filter. Verify the filtered count matches the summary.

## Reduce repetition

| Area | What users encounter | Suggested change |
| --- | --- | --- |
| First rental | Agreements, Payments, Bills, Deposits and Reports all show the same setup step. Choosing Entire property jumps from step 1 to 3. | Keep the checklist on Dashboard. Explain what each empty section will show and link to the next step. Mark the auto-created room as complete. |
| Guided demo | The guide suggests adding Maple House, which already exists. The agreement form then offers two identical Maple House options with neither selected. | Use a distinct example name and preselect the property, room and tenant just created. Show addresses when names match. |
| Properties | On an empty page, **Add property** and **Get started** open the same form. | Use one clearly named **Add property** action. |
| Agreements | **Create new tenant** appears in the dropdown and immediately below it. The review lists five inapplicable utilities after **No shared bills**. After saving, the same tenant and room appear in the confirmation, filter and card. | Keep one creation action. Summarize uniform bill choices in one line. Put first-payment and deposit actions on the saved card. |
| Payments on mobile | **All**, **All charges** and **Clear filters** have overlapping meanings. At 375 × 812 in demo mode, the first Record button is partly below the fold. | Keep one charge-type selector, one time selection and a single reset. Show applied date and tenant filters beside the reset. |
| Bills | An unfiltered $180 electricity bill shows **Full bill $180**, **Billed $180**, then the same billing dates under each share. | Show the total and dates once. Retain full and selected totals when filtering to a subset of shares. |
| Tenants and deposits | Applying $520 of a deposit to rent produces an **Applied $520** row in both Recent payments and Deposit activity. An agreement requiring no deposit shows **Settled** and **View history** with no transactions. | Label the event **Deposit applied to rent** in both views so it is clear no new money came in. Use **No deposit required** when there has been no activity. |
| Reports | Dashboard calls direct receipts **Rent collected**. Reports calls them **Rent received** and uses **Collected** for amounts applied to charges, including deposits. | Use **Rent received** for direct receipts throughout and **Rent covered** for amounts applied to scheduled rent. Keep the explanation of due dates and receipt dates. |
| Settings and language | Desktop Settings has two visible language selectors. The automatically created **Whole property** room stays in English in the Vietnamese interface. | Keep one selector visible on Settings. Translate the generated room label while preserving names entered by users. |

## What to keep

Keep **Record** beside a specific charge and **Record payment** at the page level. The first preselects the tenant, charge and amount. The second supports payments across multiple periods. These shortcuts serve different tasks.

## Review coverage

Walked through all nine sections in headless Edge on desktop and at phone widths. Checked sign-in, registration and reset screens, first-rental setup, the demo, payment and deposit recording, and report links. The mocked account-language and shared-access browser tests passed. At 360 pixels, all nine sections fit horizontally in all five supported languages.

Testing used simulated account responses and sample data. Live email delivery, production data, physical devices and full translation quality were outside this review.
