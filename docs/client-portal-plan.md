# Client portal: build plan (8 Dec 2026)

Basis: annex plans of 3 and 8 December 2026 (ruling 7ee9893, Dax's advance 2bc2733/f709d54,
refreshed plan d018294), checked against this repo's real stack.

## The stack, as found
Static HTML in `site/`, built and linted by a Nix flake (`nix build .#site`, `nix flake check`),
hosted on **Cloudflare Workers static assets** (`wrangler.jsonc`, deploy on merge to `main`),
DNS in the same Cloudflare zone. PR gate: `.github/workflows/check.yml`. No server code, no
auth, no storage, no mail path, no JS toolchain yet.

## Choice: Option B on Cloudflare
The earlier plans were stack-agnostic. This stack makes Option B natural: a **separate Worker**
(`portal/`), **R2** for private storage, **Cloudflare Access** for login and MFA. Same vendor,
same zone, no new account type, little security code of ours (Access does identity; we verify
its JWT and enforce per-client isolation). It is a separate Worker so the live site's deploy
is unchanged. Hosted-portal Option A and Option C remain open (decision 1).

## Slices
1. **This slice:** auth check, isolation, upload to quarantine, manual release, publish,
   client download, audit, tests, flake gate. Fake data only.
2. Staff web page; notice email on publish (link only; mail path to choose, none exists).
3. Malware scanning in place of manual release (decision 3).
4. Retention and offboarding (export or delete), backup of the bucket, audit view.
5. Hardening: rate limits, size per client, alerting, runbook, pen-test pass.

## Decisions for Lord Gig (filed as a ruling; nothing proceeds on these by default)
1. **Confirm Option B on Cloudflare** (versus a hosted portal product).
2. **Hostname and creating the live bucket, Access application and secrets**: irreversible or
   confidentiality-bearing; the crew creates none of it.
3. **Scanning:** managed (extra service, per GB) or self-run ClamAV, or manual release only.
4. **Retention and backup** of appraisal workfiles (USPAP five years, secondary source); where
   a second copy lives.
5. **MFA method** in Access (emailed one-time PIN or authenticator via an IdP).
6. **Legal checks** Dax flagged (licence state, lender or AMC terms, Safeguards Rule): not done.
7. **The first client** is mapped only by a secret (`CLIENTS`); no client name or address is in any file here.
