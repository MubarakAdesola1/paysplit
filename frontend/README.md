# PaySplit frontend

From this directory, run the following commands with Node.js 20.19+ or 22.12+.

```sh
npm ci
npm run dev
npm run build
npm run preview
```

Vite prints the local address for development and preview. For static hosting, configure a history fallback to `index.html` so React Router can resolve direct links such as `/admin/users`.

The homepage is at `/`. In demo mode, `/dashboard` opens the verified sample customer. Use `/signup` to try the unverified demo flow, `/signin` to resume the local demo, or `/admin` for the separate admin area. The sample salary cycle starts at ₦600,000. Four active rules allocate ₦60,000, ₦100,000, ₦50,000, and ₦200,000, leaving ₦190,000 after a demo run.

## Data and API integration

Fictional customers, destinations, salary rules, ledger entries, and the split calculation live in `src/demo.js`. Customer changes persist in browser local storage, and the dashboard and wallet screens derive balances from the ledger. Admin screens use their own read-only sample dataset for financial activity. Sign-in, verification, and split execution are simulated. Beneficiary accounts are limited to masked fictional choices. The app uses predefined verification references and keeps passwords out of persisted state.

API mode uses the authenticated service in `src/walletApi.js` for wallets, beneficiaries, split rules, salary setup, verification, and ledger history. The backend verifies the Supabase access token before serving customer data.

## Live Figma audit and responsive layout

The linked User Flow section is on **Web App design**. Its desktop sections cover Authentication, KYC, Dashboard, Setup Checklist, Split Rules, Transactions and Receipt, Wallets and Beneficiaries, Profile & Setting, and Analytics. The same page has a separate admin area with login, overview, user management and verification, and settings. The **App Design** page contains 390 px companion frames for onboarding and password recovery, dashboard and notifications, history, destinations, split rules, profile, verification, and salary setup. The file also contains landing, walkthrough, style-guide, icon, and cover pages.

- Desktop uses the web design's top navigation, light panels, tables, centered form dialogs, and right-aligned transaction and rule details.
- Phone layouts use the App Design inventory's inset bottom navigation, swipeable salary cards with controls, and list-style history, beneficiary and rule views. The salary gauge appears before cash flow. Dialogs move to bottom sheets, while authentication takes the full viewport. Device status bars belong to the operating system and are omitted from the web UI.
- At tablet widths, the desktop navigation moves onto its own row, dashboard summary cards use two columns, tables scroll inside their panels, and forms stay within the viewport. No dedicated tablet web frame appeared in the live inventory.
- The latest audit compared the web landing, welcome, dashboard, salary setup, transaction panel and admin sign-in with their Figma renders. Mobile references covered login and recovery, welcome, dashboard, notifications, wallets, beneficiaries, split rules, transaction details and profile. The web Split Rules design used its supplied SVG export. Some mobile detail and dialog variants had metadata only, and the file had no dedicated tablet frames. The landing uses a supplied dashboard export in the laptop because the separate device and store artwork downloads were unavailable. The standalone Verification screen is the approved exception.

The landing page is available at `/` and `/landing`. Demo email and identity challenges use the displayed demo codes. The admin demo has its own sign-in at `/admin/signin`. In API mode, customer routes wait for Supabase to restore the session before redirecting signed-out visitors to `/signin`.

## Phase 1 wallet API

Copy `.env.example` to `.env.local` and set `VITE_API_BASE_URL` to the FastAPI origin, such as `http://127.0.0.1:8000`. The versioned URL `http://127.0.0.1:8000/api/v1` also works. Add the exact Vite origin you open in the browser to the backend's `FRONTEND_ORIGINS`. Set `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` for the same project used by FastAPI. Sign in at `/signin` with an existing confirmed Supabase user and open **Destinations → Wallets**. Leaving the API base URL empty keeps the existing demo flow. The wallet API uses integer kobo. The wallet form displays and accepts naira. See [backend setup](../backend/README.md) for PowerShell commands.

In API mode, use **Destinations → Beneficiary** to manage fictional, masked beneficiaries and **Split Rules** to save draft rules. **Preview Split** estimates allocations for a hypothetical salary and selected saved rules.

**Profile Verification** launches the configured Dojah sandbox widget. **Salary Setup** displays the selected provider’s test collection account after eligible provisioning. For HePaid, save the beneficiary's sandbox account number and bank code before activating its rule. Use **Run Now → View Run → Check Payout Status** to reconcile a confirmed cycle’s payouts. **Transactions** shows payout statuses and makes receipts available for posted test movements. The [backend README](../backend/README.md) lists provider settings, webhook URLs and local test commands.

## Vercel deployment

1. Import the repository with `frontend` as **Root Directory** and **Vite** as the framework preset. Use `npm ci` to install, `npm run build` to build, and `dist` as the output directory. `vercel.json` serves the React app on direct visits to nested routes.
2. Set the Production build variable `VITE_API_BASE_URL=https://paysplit-backend-txwr.onrender.com/api/v1`. Set `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` for the same hosted test project as the Render backend. Keep HePaid and Dojah secrets in the backend environment.
3. Add `https://frontend-delta-orcin-82.vercel.app` to Render's `FRONTEND_ORIGINS` and preserve any other approved origins. Configure the Supabase signup email below.
4. Open `/signin` directly and sign in with a confirmed, Dojah-eligible test user. In **Salary Setup**, provision a test account, refresh, and confirm the same account appears. Open **Transactions** and verify the signed-in user's history or empty state. In a separate session with a confirmed unverified user, verify Salary Setup is gated and the provisioning API returns `403`.

### Signup and email verification code

In the hosted Supabase project, keep **Authentication → URL Configuration → Site URL** set to `https://frontend-delta-orcin-82.vercel.app`. Signup codes are entered at `/check-email`, so this flow needs no redirect. Preserve approved redirect URLs for other auth flows. The previous `/auth/confirm` route remains available for signup links already sent.

Enable email signup and **Confirm email** in **Authentication → Sign In / Providers → Email** and set the email OTP length to `6`. In **Authentication → Email Templates → Confirm signup**, replace the confirmation link with a code and leave other templates as they are. For example:

```html
<h2>Your PaySplit verification code</h2>
<p>Enter this six-digit code on the PaySplit signup screen:</p>
<p><strong>{{ .Token }}</strong></p>
```

PaySplit calls Supabase's signup resend and email OTP verification endpoints. After Supabase confirms the code and returns a session, PaySplit opens the welcome screen. KYC and Salary Setup follow separately. [Supabase email templates](https://supabase.com/docs/guides/auth/auth-email-templates) · [Verify a signup OTP](https://supabase.com/docs/reference/javascript/auth-verifyotp)

For customer password recovery in API mode, allow `https://frontend-delta-orcin-82.vercel.app/reset-password` in **Authentication → URL Configuration**. Add the exact local origin plus `/reset-password` for local delivery testing. The **Reset password** email template can use `{{ .ConfirmationURL }}` for a reset link or `{{ .Token }}` for a six-digit recovery code. Signup continues to use the separate code-only **Confirm signup** template. [Supabase password recovery](https://supabase.com/docs/reference/javascript/auth-resetpasswordforemail)

The welcome screen leads to `/verification`, which opens one Dojah sandbox session and polls authenticated FastAPI status after the widget exits. `/setup` opens the existing overlay, with test Salary Setup in API mode and the designed salary-partition wizard in demo mode. The backend gates account provisioning on eligibility. Salary provisioning, provider-confirmed deposits, and payout reconciliation require working provider credentials. Admin screens use fictional users. In API mode, Edit Wallet updates the signed-in owner’s wallet details while preserving its posted balance and ledger history.

For public signup email, enable **Authentication → SMTP Settings → Custom SMTP**. Use the regional SMTP host, port `587` with STARTTLS, and current SMTP username and password from the intended **ZeptoMail Mail Agent → SMTP/API → SMTP**, plus a From address on a verified domain. Enter the credentials only in Supabase's SMTP settings. The prior ZeptoMail check reached TLS and failed at SMTP AUTH with `535`. Supabase's default sender is limited to project team addresses. Verify public delivery with a fresh test inbox outside the project team, paste the received code into PaySplit, and check that the welcome screen opens. [Supabase custom SMTP](https://supabase.com/docs/guides/auth/auth-smtp) · [ZeptoMail SMTP setup](https://www.zoho.com/cpaas/articles/smtp-configuration.html)
