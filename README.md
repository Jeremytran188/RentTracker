# RentTracker

A Next.js landlord dashboard for recording manual transactions. No payment processing or tenant accounts.

## Local demo

Use Node 22 and npm. On Windows PowerShell use npm.cmd if script execution is restricted.

```sh
npm ci
npm run dev -- --hostname 127.0.0.1
```

Open http://127.0.0.1:3000. With both Supabase environment variables absent, development mode uses fictional data and browser local storage. Anyone using that browser profile can access it. Use sample information only. Settings → Clear demo records starts an empty portfolio. Production builds require Supabase.

Start with Properties → Add property → Add room. Add a tenant, then create and review an agreement. Open Schedule to review charges or record rent using the arrow on a charge. Use the payment form's oldest-first option to cover several periods. Expand transaction details to inspect allocations or void a mistake before entering its replacement.

## Private accounts

1. Create a Supabase development project. Apply [the initial migration](supabase/migrations/001_portfolios.sql) in the SQL editor once.
2. Copy .env.example to .env.local. Set NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY to the project URL and public anon or publishable key. Never use a service role key. Restart Next.js.
3. Enable email and password registration, email confirmations and password recovery. Set the development site URL and allowed redirect URL to http://127.0.0.1:3000. Use separate browser profiles to register two test accounts.
4. Create a property as A. In B's session, check that no A data appears. With B's authenticated Supabase client, query portfolios filtered by A's owner UUID and try an update filtered the same way. Both should return zero rows. Confirm A's data remains intact. Test sign-out, reset links and password changes.

The app loads a single JSONB portfolio per account. The migration enforces owner row policies, unique local IDs, record links and non-overlapping room agreements. Charges and allocations are derived from terms, bill shares and dated transactions. Application code validates financial rules. Owners with direct database access to their own document can bypass application validation. This is intended for small portfolios. Cloud writes compare revisions to prevent silently overwriting another session. Reload before retrying conflicts. Demo storage is independent and has no cloud sync.

## First-release decisions

- Open landlord registration. USD amounts use integer cents. Dates follow the browser's local calendar. Move-in and move-out are inclusive. A room can be rented again the following day.
- Coverage starts at move-in. The first due date is explicit and takes priority over the advance or arrears label. Weekly and fortnightly periods span 7 and 14 days. Monthly and quarterly coverage and due dates use independent anchors, clamping missing dates to month end and returning to the anchor when possible.
- Changes start a new schedule on their effective date. The previous period ends the day before. Short periods cost the full rate times occupied days divided by scheduled days, rounded to the nearest cent. End agreement permits a final override. Voiding a targeted payment may be necessary before shortening a paid term.
- The default schedule looks ahead one year. A later report end extends the projection. Rent payments can target one charge or automatically cover oldest dues including projected charges. Remaining funds appear as credit. Extending the projection can allocate that credit. Voids preserve the original entry and reason. Payment dates cannot be in the future.
- Shared bills include selected overlapping agreements only. Equal splits assign leftover cents in selection-list order. Manual shares support partial occupancy. Custom bills use a single shared arrangement category and individual bill names.
- Deposit receipts, returns, deductions and applications have their own balance. Applications reduce a selected charge. Rent received counts direct rent receipts. Reports filter transactions by date received and charges by due date. CSV exports include void reasons and transaction types. Exclude voided rows from totals.

## Verification

```sh
npm test
npm run build
npm run test:browser
```

The browser test requires Edge and the unconfigured demo server running on port 3000. It uses a fresh browser context. Unit tests include an embedded PostgreSQL instance with stubbed Supabase Auth identities. These checks do not exercise hosted email delivery or production permissions.

## Launch and recovery checklist

- Create a private GitHub repository and push the reviewed source. Import it into Vercel. Configure independent production and preview Supabase projects and environment values before building. Apply migrations to each and set matching authentication site and redirect URLs.
- Confirm row security and grants on portfolios, run the two-account checks above against the deployed site and verify the full workflow on desktop and a physical phone.
- Enable daily database backups with retention appropriate to the portfolio. Keep encrypted off-site copies, restrict access and test restoration into an isolated project before launch and quarterly thereafter. Verify owner IDs, Auth links, record counts and balances before switching traffic. CSV files alone cannot restore portfolios.
- Invite testers only after confirming privacy and recovery. Collect feedback on adding a property, creating an agreement and recording payment.

