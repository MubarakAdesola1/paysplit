# PaySplit Backend · Phases 1–3

FastAPI provides owner-scoped profiles, wallets, beneficiaries, and draft split rules backed by PostgreSQL. React stays in `frontend/`. Use Python 3.12, PostgreSQL, and a Supabase Auth project with email/password sign-in and an existing confirmed test user.

## Local setup in Windows PowerShell

From the repository root:

```powershell
Set-Location backend
py -3.12 -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements-dev.txt
Copy-Item .env.example .env
notepad .env
```

Create a local PostgreSQL database and login role, or use a development database where the login can create schemas. Set these values in `backend/.env`:

| Setting | Value |
| --- | --- |
| `DATABASE_URL` | PostgreSQL connection string, for example `postgresql+psycopg://paysplit:<password>@127.0.0.1:5432/paysplit`. URL-encode special characters in the password. |
| `SUPABASE_URL` | Supabase **Project URL**, for example `https://<project-ref>.supabase.co`. |
| `SUPABASE_PUBLISHABLE_KEY` | The project's publishable key or legacy anon key. |
| `FRONTEND_ORIGINS` | JSON array or comma-separated list of exact origins. Include the origin you open in your browser, such as `["http://localhost:5173"]`. |
| `APP_ENV` | `development` enables the OpenAPI docs. Use `production` to disable the docs. |

Use a development or disposable database for this setup. The migration creates the `paysplit` schema. Keep it outside any Supabase Data API exposed schemas. The database URL and password belong in the backend environment only.

Run the migration and start the API:

```powershell
.\.venv\Scripts\python.exe -m alembic upgrade head
.\.venv\Scripts\python.exe -m uvicorn app.main:app --reload --port 8000
```

In a second PowerShell window:

```powershell
Invoke-RestMethod http://localhost:8000/health
Invoke-RestMethod http://localhost:8000/ready
```

Development docs are at `http://localhost:8000/docs`. Readiness requires a reachable, migrated database.

| Method | Route | Behavior |
| --- | --- | --- |
| GET | `/api/v1/me` | Returns the authenticated identity and initializes the owner's profile if needed. |
| GET | `/api/v1/wallets` | Lists the authenticated owner's wallets, newest first. |
| POST | `/api/v1/wallets` | Creates an NGN wallet with zero balance. Accepts `name`, `category`, optional integer `target_kobo`, and optional `color`. |

For example, `{"name":"Emergency fund","category":"Emergency","target_kobo":250000}` creates a wallet with a target of ₦2,500. Send the signed-in user's Supabase access token in `Authorization: Bearer <token>`. FastAPI checks it with the configured project's Auth endpoint and uses the identity returned by Supabase. The browser payload contains only wallet fields.

## Connect the frontend

In a second PowerShell window from the repository root:

```powershell
Set-Location frontend
npm ci
Copy-Item .env.example .env.local
notepad .env.local
```

Set `VITE_API_BASE_URL=http://localhost:8000/api/v1`. Set `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` to the same project and publishable key configured on the backend. Start Vite with `npm run dev`, open `/signin`, and sign in with an existing confirmed user in that Supabase project. Open **Destinations → Wallets** to list and create wallets. Sign in with a second confirmed user to check ownership isolation.

With `VITE_API_BASE_URL` empty, the frontend runs in demo mode. API mode uses authenticated data for wallets, beneficiaries, split rules, salary setup, verification, balances, and transaction history. The admin interface, analytics, and other settings use demo data.

## Run tests

The auth transport tests run without a database. Wallet integration tests require PostgreSQL. Use a separate disposable database created for this test run.

```powershell
Set-Location backend
$env:TEST_DATABASE_URL = 'postgresql+psycopg://paysplit:<password>@127.0.0.1:5432/paysplit_test'
$env:DATABASE_URL = $env:TEST_DATABASE_URL
.\.venv\Scripts\python.exe -m alembic upgrade head
.\.venv\Scripts\python.exe -m pytest
Remove-Item Env:DATABASE_URL
Remove-Item Env:TEST_DATABASE_URL
```

The tests replace the outgoing Supabase Auth and Paystack HTTP transports. Dojah tests send signed fixture events to the real webhook route. The bearer-token dependency, signature checks, request validation, and PostgreSQL queries still run. The application has no test authentication option.


## Phase 2 beneficiary and split-rule API

Apply the migrations with `python -m alembic upgrade head` using the backend environment above. Use fictional beneficiary details during testing. The API validates ten account digits, retains only the last four, and returns only those four for masking in the UI. Beneficiaries are unverified in Phase 2.

| Method | Route | Behavior |
| --- | --- | --- |
| GET, POST | `/api/v1/beneficiaries` | List owned beneficiaries or create one with `name`, `category`, `bank_name`, `account_number`, and optional `narration`. |
| GET, PUT | `/api/v1/beneficiaries/{id}` | Read or replace editable fields. Omit `account_number` to keep the existing last four digits. |
| GET, POST | `/api/v1/split-rules` | List owned rules or create a draft. |
| GET, PUT | `/api/v1/split-rules/{id}` | Read or replace a draft rule. |
| POST | `/api/v1/split-rules/preview` | Calculate a read-only estimate for `salary_kobo` and the selected `rule_ids`. |

A rule takes `name`, integer `priority` (1–10), exactly one of `wallet_id` and `beneficiary_id`, and exactly one of `fixed_kobo` and `percentage_bps`. A destination can have a single saved rule. The backend saves new and edited customer rules as drafts. Requests for missing or other owners' records return the same 404 response.

Enter amounts as integer kobo in API requests. For example, ₦600,000 is `60000000` kobo and 10% is `1000` basis points. Preview uses the original salary for every percentage, rounds down to the nearest kobo, and orders by priority and then creation order. An allocation that cannot be funded in full is skipped and the next rule is considered. Preview never moves money or changes saved rules. Open **Split Rules → Preview Split** to use it in the frontend.


## Phase 3 salary ledger and split runs

Run `python -m alembic upgrade head` before starting FastAPI. Use a disposable database for the test suite. The migration checks that legacy wallet balances are zero before replacing the balance column, and an empty Phase 3 ledger can be downgraded to Phase 2. A posted ledger requires a forward migration to correct its schema.

Each NGN movement stores equal debit and credit legs together. The `paysplit.ledger_entries` view exposes both legs. Wallet and salary balances are calculated from posted credits less posted debits. Posted journal records and the corresponding salary and run records are immutable. The internal reversal service appends the inverse movement once and keeps the original. Reverse any wallet allocations before reversing their salary credit.

The backend records one confirmed salary credit per owner and month and one credit per external reference. Each credit can have one completed split run. Automatic processing and Run Now invoke the same execution service. Run Now returns the stored result for a cycle already processed. New runs require a financially eligible profile and at least one active rule. New or edited rules from the customer API are drafts. The PostgreSQL test fixtures set eligibility and activate rules directly in the disposable database.

| Method | Route | Behavior |
| --- | --- | --- |
| GET | `/api/v1/salary-credits` | List the signed-in user's confirmed pay cycles and associated runs. |
| POST | `/api/v1/split-runs` | Run against a confirmed cycle using `{"pay_cycle":"2026-12-01"}`. |
| GET | `/api/v1/split-runs/{id}` | Read the signed-in user's stored run and per-rule outcomes. |

To record a fictional credit locally, use a profile UUID from your disposable database. Run the harness from `backend/` in PowerShell:

```powershell
$env:APP_ENV = 'development'
$env:DATABASE_URL = 'postgresql+psycopg://paysplit:<password>@127.0.0.1:5432/paysplit_test'
.\.venv\Scripts\python.exe -m tools.confirm_salary --owner-id '<local-profile-uuid>' --reference 'local-dec-2026-001' --pay-cycle '2026-12-01' --amount-kobo 60000000
```

Add `--record-only` to leave a confirmed credit for Run Now. The harness is a local CLI. Its configuration accepts loopback database hosts in development. Customer routes never create confirmed credits or grant eligibility.

The ₦600,000 mixed-destination fixture allocates ₦210,000 to wallets and records a simulated ₦200,000 beneficiary outcome, leaving ₦190,000 unallocated. Since the beneficiary simulation has no journal movement, the posted salary account balance is ₦390,000. Use **Split Rules → Run Now** to view these amounts and the per-rule results. **Preview Split** remains an independent read-only estimate that can include drafts.

## Phase 4A provider sandboxes

Use a dedicated test database. With the target confirmed, `python -m alembic upgrade 20261209_0003` stops at the Phase 3 ledger. Serving Phase 4A on a confirmed test target requires `python -m alembic upgrade head`, which adds the provider mapping and verification-attempt tables. For migration and integration tests, point both `DATABASE_URL` and `TEST_DATABASE_URL` at disposable PostgreSQL, upgrade to head, then run `python -m alembic check` and `python -m pytest`.

If the hosted project's direct address is unreachable from an IPv4 network, copy that project's **Session pooler** connection string from **Supabase Dashboard → Connect** into the ignored backend `.env`. Use the pooler's port 5432 and require TLS. [Supabase connection modes](https://supabase.com/docs/guides/database/connecting-to-postgres)

| Environment variable | What to configure |
| --- | --- |
| `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY` | The hosted test project. Use an existing confirmed test user to sign in through the frontend. |
| `DOJAH_SANDBOX_APP_ID`, `DOJAH_SANDBOX_PUBLIC_KEY`, `DOJAH_SANDBOX_WIDGET_ID` | A published sandbox EasyOnboard flow with the Nigeria country selection, required NIN or BVN government-data verification, and required selfie liveness. |
| `DOJAH_WEBHOOK_SECRET` | The signature secret for the sandbox `kyc_widget` subscription. Register `https://<api-host>/api/v1/webhooks/dojah`. |
| `PAYSTACK_TEST_SECRET_KEY` | A Paystack `sk_test_` key from a test integration with Nigerian Dedicated Virtual Accounts enabled. Configure the test webhook at `https://<api-host>/api/v1/webhooks/paystack` with the documented `x-paystack-signature` signature mode. |

Enter only sandbox data in the Dojah widget. The backend accepts a signed result for the configured widget and an open, owner-bound attempt. Eligibility requires completion and passed Nigerian government ID and liveness checks. PaySplit stores the attempt reference and resulting status. Identity numbers, images, and image links stay out of PaySplit logs and storage. Keep raw webhook body logging disabled in reverse proxies and observability tools. [Dojah hosted flow results](https://docs.dojah.io/api-reference/hosted-flows-easyonboard/flow-results-webhooks) · [Dojah webhook signatures](https://docs.dojah.io/api-reference/core-concepts/webhooks-signatures)

In **Salary Setup**, a user with confirmed Supabase email and financial eligibility can provision a `test-bank` account. Supply fictional names and a Nigerian test phone number in `+234` format. PaySplit forwards the phone number to Paystack without storing it. Use a test integration that supports direct DVA creation without submitting additional identity data to PaySplit. Open each saved draft in **Split Rules** and activate it before sending a test deposit through the Paystack demo bank. Edited rules return to draft. [Paystack customer requirements](https://paystack.com/docs/api/customer/#create) · [Paystack Dedicated Virtual Accounts](https://paystack.com/docs/payments/dedicated-virtual-accounts/) · [Paystack test payments](https://paystack.com/docs/v2/developer-tools/integration/test-payments)

The webhook accepts signed test `charge.success` events for a dedicated Nigerian account. PaySplit retrieves the transaction from Paystack and matches its reference, amount in kobo, NGN currency, receiver account, and customer code before recording salary. The verified payment timestamp determines the pay-cycle month in Africa/Lagos. The Phase 3 constraint allows one confirmed credit per owner and month. Check that a second delivery returns the same credit and run. The signed event and verify response both need to include the DVA receiver account for the check to pass. [Paystack webhook signatures](https://paystack.com/docs/payments/webhooks/) · [Paystack Verify Transaction](https://paystack.com/docs/api/transaction/#verify)

API history combines posted test movements and separately labeled split outcomes. Statement CSV and receipts represent posted movements. Beneficiary amounts show as **Awaiting payout integration** and remain in the posted salary balance. The provider adapters have no transfer integration.
