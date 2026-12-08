# Client portal (first slice)

A Cloudflare Worker, separate from the static site (`../wrangler.jsonc` is untouched), so
merging this changes nothing that is deployed. **Nothing here is live**: no route, no
bucket, no secrets, no accounts.

What it does: clients upload documents (held in quarantine until the appraiser releases
them); the appraiser publishes a finished appraisal into the client's own area; the client
downloads it. Every upload, release, view, publish and download writes an audit event.

## Design

- **Identity and MFA: Cloudflare Access** in front of the Worker. The Worker verifies the
  Access JWT itself (signature, audience, issuer, expiry) on every request; any doubt is a 401.
- **Who is who** comes from two Worker secrets, never the repo: `CLIENTS` (email to client id)
  and `STAFF` (list of appraiser emails). A client's storage prefix comes from that map,
  never from the request path, so client A cannot name client B's files. Disabling a client
  is removing the email from `CLIENTS`; it takes effect on the next request.
- **Storage: R2**, private, binding `PORTAL_BUCKET`. Layout: `quarantine/<id>/`,
  `clients/<id>/uploads/`, `clients/<id>/deliverables/`, `audit/<date>/` (one object per event, never rewritten).
- **Downloads** stream through the Worker after the access check and the audit write
  (audit failure means no file). `Cache-Control: no-store`, `attachment`, `nosniff`.
  No signed URLs in this slice, so no bearer link can leak.
- **Upload rules** (`src/rules.js`): extension allow-list matched to content type, safe file
  names only, 25 MB cap (`MAX_UPLOAD_BYTES`), no empty files.
- **CSRF**: data requests need `X-Portal: 1`; state changes also need a same-origin `Origin`.
- No client data is logged: the code never calls `console`; audit holds who, what, when, size, never contents.

## Staff API (no staff UI yet)

All under `/api/staff/clients/<client-id>/`: `GET quarantine`, `POST release/<stored-name>`,
`GET uploads/<stored-name>`, `PUT deliverables/<name>` (body is the file, with its content type).
Staff reaches only client ids present in `CLIENTS`.

## Tests

`cd portal && node --test test/*.test.js` (also the flake check `portal-tests`, so CI runs it).
Fake data only: `client-001`, `client-002`, `*.example.test`. Covers token forgery, isolation,
traversal, type and size limits, CSRF, audit fail-closed, and the upload-to-delivery flow.

## Not in this slice (each is a decision or a later step)

Malware scanning (releases are manual), notice email on publish, staff web page, retention
and offboarding tooling, backups, rate limiting, key-ring rotation. See `../docs/client-portal-plan.md`.

## Going live (Lord Gig's steps; the crew does none of them)

1. Create the R2 bucket; put its name in `wrangler.jsonc`.
2. Create a Cloudflare Access application for the portal hostname (one-time PIN or an IdP;
   require MFA), allow only the listed emails; copy its AUD tag and team domain into `vars`.
3. `wrangler secret put CLIENTS` and `STAFF` with the real addresses (the first client).
4. Choose the hostname and route (e.g. a `portal.` subdomain), then deploy this Worker.
