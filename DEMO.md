# PaySplit demo script

Target length is 4 minutes 30 seconds. Open the app with an eligible sandbox profile, verified from the server. Avoid showing keys, full account numbers, identity numbers, or private provider payloads.

| Time | On screen | Narration |
| --- | --- | --- |
| 0:00–0:40 | Sign in, dashboard, profile verification | “PaySplit lets you decide how incoming salary should flow. Supabase signs users in, and confirmed Dojah identity and liveness checks unlock Salary Setup.” |
| 0:40–1:25 | Salary Setup, wallet, and beneficiary rule | “Salary Setup provisions the user’s HePaid test collection account and returns the same account on repeat. Here are the wallet and beneficiary rules. The beneficiary destination is stored encrypted, and the interface shows only its last four digits.” |
| 1:25–2:35 | Isolated deposit fixture, salary history, and the split | “The Monnify simulator is blocked in this environment. This deposit is a fixture in disposable PostgreSQL. The backend verifies the provider-shaped transaction before posting one salary credit and one split run. I’ll replay the event to show both records remain single.” |
| 2:35–3:35 | Run Now → View Run → Check Payout Status | “This is a fixture-funded payout. The incoming credit was simulated in the isolated test database. PaySplit sent the beneficiary payout to the real HePaid sandbox and reconciled it to Succeeded. Checking again reuses the original provider reference.” |
| 3:35–4:30 | Receipt, ledger test coverage, README, and deployment checklist | “Wallet and salary movements remain auditable. Fixtures also prove that confirmed failure or reversal releases a reserve exactly once. The live salary deposit, email delivery, and public frontend smoke test are still pending. The README documents each check and the tools behind it.” |

Use the verified source for each scene. The hosted flow can replace the fixture scene once a signed result and provider verification confirm a real test deposit and the public frontend is deployed. ZeptoMail SMTP authentication currently returns 535. Mark delivery as verified after replacement credentials authenticate and a test inbox receives both the completed-split and failed-transfer messages.
