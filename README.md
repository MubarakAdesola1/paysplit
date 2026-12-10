# PaySplit

PaySplit routes an incoming salary to savings wallets and beneficiaries according to a user's split rules. The backend records money in integer kobo and derives balances from posted ledger entries. The demo shows the full product experience with fictional data.

## Run locally

The React app uses Node.js 20.19+ or 22.12+. The FastAPI backend uses Python and PostgreSQL. For setup commands and configuration, see the [frontend guide](frontend/README.md) and [backend guide](backend/README.md).

To open the demo, run `npm ci` and `npm run dev` in `frontend/` with `VITE_API_BASE_URL` empty. In API mode, configure the Supabase project and the versioned FastAPI URL, apply the Alembic migrations, and sign in with a confirmed test user. Store provider credentials in backend environment variables.

## Tool choices

| Tool | Why PaySplit uses it |
| --- | --- |
| React and Vite | The React screens share account and verification state. Vite serves the local demo and builds the static frontend. |
| FastAPI | The API validates requests before applying eligibility, ownership, and posting rules. OpenAPI documents the customer and provider endpoints. |
| Supabase Auth | Supabase manages sign-in. FastAPI verifies each access token and learns the account owner from the verified session. |
| PostgreSQL and Alembic | PostgreSQL provides database transactions and uniqueness constraints for salary credits, pay cycles, and split runs. Alembic versions the schema. |
| Dojah EasyOnboard | A hosted flow handles Nigerian government identity and liveness. PaySplit stores the verification attempt and outcome. Eligibility follows a verified backend webhook. |
| HePaid test mode | The HePaid adapter provides reserved collection accounts and idempotent payouts. The configured provider selects the account shown in Salary Setup. The separate Paystack path remains available for installations that have dedicated-account access. |
| Render | The deployed FastAPI service provides an HTTPS endpoint for provider webhooks. A static host can serve the Vite build with a React Router fallback. |
| ZeptoMail | The brief supplies transactional SMTP for split and transfer notices. SMTP authentication and event-driven delivery are assessment checks. |

## Assessment checklist

- [x] Customer screens, split estimates, salary ledger, and recorded split history.
- [x] Supabase sign-in and owner-scoped backend requests.
- [x] Dojah sandbox verification on Render, including updates to eligibility.
- [x] HePaid sandbox proof for dedicated-account creation and a beneficiary transfer. Repeating each create request with its original idempotency key returned the same provider record.
- [x] Provision and reread the same HePaid test account through local PaySplit Salary Setup using a signed Dojah fixture and real HePaid Test API. Another user sees no account.
- [x] Process one isolated, fixture-confirmed salary credit and split run. PaySplit sent one real HePaid Test payout, reconciled it to `Succeeded`, and reused the one credit and run on redelivery.
- [ ] Simulate a deposit to the HePaid test collection account and confirm it from the underlying gateway. The isolated fixture covers the PaySplit ingest and split path.
- [ ] Deliver and confirm a completed-split email and failed-transfer email through ZeptoMail.
- [x] Hosted Supabase test database migrated to `20261210_0005`. Both HePaid tables are present.
- [ ] Deploy the HePaid release to the existing [Render backend](https://paysplit-backend-txwr.onrender.com/api/v1/ready) with `SALARY_PAYMENT_PROVIDER=hepaid` and the HePaid test credentials. Verify readiness and webhook registration after deployment.
- [ ] Publish the frontend and smoke-test the public URL. Configure the frontend API and Supabase settings, add its exact origin to `FRONTEND_ORIGINS`, and verify direct links to customer screens.
- [x] README with setup, implementation overview, and tool choices.
- [ ] Record and submit the 3–5 minute demo. [Demo script](DEMO.md)

The HePaid test account has no observed incoming credit. The Monnify simulator returned HTTP 403 from the test environment. The hosted API requires a signed webhook and provider confirmation before it posts a salary credit. ZeptoMail accepted the TLS connection and rejected SMTP authentication with code 535. Delivery is unverified until replacement credentials authenticate and a test inbox receives both the completed-split and failed-transfer emails. The hosted frontend deployment is pending.

## Demo outline

1. **0:00–0:45** Sign in, show the user dashboard, and confirm verification status.
2. **0:45–1:30** Open Salary Setup, show the test collection account without revealing the account number, and activate one savings rule and one beneficiary rule.
3. **1:30–3:00** Show the isolated fixture-funded deposit and the resulting split, wallet balances, real HePaid sandbox payout status, and receipt.
4. **3:00–4:15** Replay the fixture event and show the unchanged credit, split, and payout counts. State that the provider deposit and ZeptoMail delivery checks are pending.
5. **4:15–4:30** Point viewers to the setup guides, tests, and deployment checklist.
