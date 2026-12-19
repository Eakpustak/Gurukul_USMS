# Go-live checklist

Phase 9 ends when every line here is ticked and the sign-off at the bottom is filled in. Lines marked **person** can't be done by code: someone has to do them and put their name and the date beside them.

## Server

- [ ] `/opt/usms/.env` has `SECRETS_KEY` (two-step sign-in, saved SMTP and gateway keys, health records need it) and a copy is kept off the server. **person**
- [ ] `PUBLIC_API_URL` reaches the api container. `docker-compose.prod.yml` doesn't pass it yet, so SMS delivery reports stay off until that line is added. **person**
- [ ] First-admin lines (`SEED_ADMIN_*`) removed from `.env`. **person**
- [ ] `backup.sh` runs nightly with `BACKUP_REMOTE` set, and the passphrase is kept somewhere that isn't the server. **person**
- [ ] `restore-drill.sh` passed on the server; result written in `DEVOPS.md §6`. **person**
- [ ] Uptime ping on `/ready` and the backup heartbeat alert a person. **person**

## Tests

- [ ] `pnpm check` is green in CI for the release.
- [ ] Load test: 500 users on staging, p95 ≤ 300 ms, under 1 % failed (`pnpm load:test`, `DEVOPS.md §9`). **person**
- [ ] Phase 3–8 flows clicked through in a browser on staging, and print layouts checked on paper. **person**
- [ ] Payment gateways (Razorpay, Cashfree, PhonePe) checked in their sandboxes with real test keys: pay, webhook, refund. **person**
- [ ] SMS gateway: a real code and a delivery report. **person**

## Security and privacy

- [ ] `SECURITY-CHECKLIST.md` has no open line that blocks launch.
- [ ] Penetration test done by someone outside the team; findings fixed. **person**
- [ ] A lawyer has reviewed the privacy notice, consent wording and how long records are kept (DPDP Act). **person**
- [ ] Every Super Admin, Principal and Accountant has two-step sign-in on. **person**

## People

- [ ] Pilot with 1–2 classes; problems fixed. **person**
- [ ] User manual read by the school office; Hindi and Odia wording reviewed by a fluent speaker. **person**
- [ ] Training videos recorded. **person**
- [ ] Support contact and incident runbook (`DEVOPS.md §8`) known to whoever is on call. **person**

## Sign-off

| Role      | Name | Date |
| --------- | ---- | ---- |
| School    |      |      |
| EakPustak |      |      |
