# PaySplit frontend

From this directory, run the following commands with Node.js 20.19+ or 22.12+.

```sh
npm ci
npm run dev
npm run build
npm run preview
```

Vite prints the local address for development and preview. For static hosting, configure a history fallback to `index.html` so React Router can resolve direct links such as `/admin/users`.

The dashboard opens with a verified sample customer. Use `/signup` to try the unverified flow, `/signin` to resume the local demo, or `/admin` for the separate admin area. The sample salary cycle starts at ₦600,000. Four active rules allocate ₦60,000, ₦100,000, ₦50,000, and ₦200,000, leaving ₦190,000 after a demo run.

## Data and API integration

Fictional customers, destinations, salary rules, ledger entries, and the split calculation live in `src/demo.js`. Customer changes persist in browser local storage, and the dashboard and wallet screens derive balances from the ledger. Admin screens use their own read-only sample dataset for financial activity. Sign-in, verification, and split execution are simulated. Beneficiary accounts are limited to masked fictional choices. The app uses predefined verification references and keeps passwords out of persisted state.

API mode uses the authenticated service in `src/walletApi.js` for wallets, beneficiaries, split rules, salary setup, verification, and ledger history. The backend verifies the Supabase access token before serving customer data.

## Live Figma audit and responsive layout

The linked User Flow section is on **Web App design**. Its desktop sections cover Authentication, KYC, Dashboard, Setup Checklist, Split Rules, Transactions and Receipt, Wallets and Beneficiaries, Profile & Setting, and Analytics. The same page has a separate admin area with login, overview, user management and verification, and settings. The **App Design** page contains 390 px companion frames for onboarding and password recovery, dashboard and notifications, history, destinations, split rules, profile, verification, and salary setup. The file also contains landing, walkthrough, style-guide, icon, and cover pages.

- Desktop uses the web design's top navigation, light panels, tables, centered form dialogs, and right-aligned transaction and rule details.
- Phone layouts use the App Design inventory's inset bottom navigation, swipeable salary cards with controls, and list-style history, beneficiary and rule views. The salary gauge appears before cash flow. Dialogs move to bottom sheets, while authentication takes the full viewport. Device status bars belong to the operating system and are omitted from the web UI.
- At tablet widths, the desktop navigation moves onto its own row, dashboard summary cards use two columns, tables scroll inside their panels, and forms stay within the viewport. No dedicated tablet web frame appeared in the live inventory.
- The live Figma connection returned the page hierarchy and detailed renders for the landing, mobile sign-in, desktop signup, verification code, and welcome. The Starter plan limit blocked the remaining detailed renders. The supplied desktop SVG/PNG exports supplied reference views for the dashboard, setup, verification, destinations, rules, transactions, profile, analytics, and admin. The Figma landing artwork returned empty downloads, so the landing uses an HTML/CSS app preview. Exact visual matching remains unverified for the mobile frames that only returned metadata and the unexported admin login, receipt panel, and other unexported dialog variants.

Public entry is available at `/landing`. The app still opens a ready-to-use sample customer at `/` on first launch. The email and identity challenges both use the displayed demo code. The admin demo has its own sign-in at `/admin/signin`. Admin and customer sign-in state is local to the browser.

## Phase 1 wallet API

Copy `.env.example` to `.env.local` and set `VITE_API_BASE_URL` to the FastAPI origin, such as `http://127.0.0.1:8000`. The versioned URL `http://127.0.0.1:8000/api/v1` also works. Add the exact Vite origin you open in the browser to the backend's `FRONTEND_ORIGINS`. Set `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` for the same project used by FastAPI. Sign in at `/signin` with an existing confirmed Supabase user and open **Destinations → Wallets**. Leaving the API base URL empty keeps the existing demo flow. The wallet API uses integer kobo. The wallet form displays and accepts naira. See [backend setup](../backend/README.md) for PowerShell commands.

In API mode, use **Destinations → Beneficiary** to manage fictional, masked beneficiaries and **Split Rules** to save draft rules. **Preview Split** estimates allocations for a hypothetical salary and selected saved rules.

**Profile Verification** launches the configured Dojah sandbox widget. **Salary Setup** displays the selected provider’s test collection account after eligible provisioning. For HePaid, save the beneficiary's sandbox account number and bank code before activating its rule. Use **Run Now → View Run → Check Payout Status** to reconcile a confirmed cycle’s payouts. **Transactions** shows payout statuses and makes receipts available for posted test movements. The [backend README](../backend/README.md) lists provider settings, webhook URLs and local test commands.

## Vercel deployment

1. Import the repository with `frontend` as **Root Directory** and **Vite** as the framework preset. Use `npm ci` to install, `npm run build` to build, and `dist` as the output directory. `vercel.json` serves the React app on direct visits to nested routes.
2. Set the Production build variable `VITE_API_BASE_URL=https://paysplit-backend-txwr.onrender.com/api/v1`. Set `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` for the same hosted test project as the Render backend. Keep HePaid and Dojah secrets in the backend environment.
3. Add the exact production Vercel origin to Render's `FRONTEND_ORIGINS` and preserve any other approved origins. In Supabase under **Authentication → URL Configuration**, set **Site URL** to the canonical frontend URL and allow the exact deployed return URLs used by the project. Retain existing approved redirect URLs.
4. Open `/signin` directly and sign in with a confirmed, Dojah-eligible test user. In **Salary Setup**, provision a test account, refresh, and confirm the same account appears. Open **Transactions** and verify the signed-in user's history or empty state. In a separate session with a confirmed unverified user, verify Salary Setup is gated and the provisioning API returns `403`.
