# cashconsults-website

The **Cash Consulting** website — Maxwell Rupp: real estate appraisals +
small-business tech support. The primary domain is
[cashconsults.com](https://cashconsults.com); `cashrealestateconsulting.com`
and `drrupp.org` redirect to it via Cloudflare redirect rules (see
[`dns/README.md`](dns/README.md)).

The site is an **Astro** project (static output), on the same pattern as
kottonmouth and christina-website. A Nix flake builds and lints it, and
Cloudflare Workers Builds builds and deploys `dist/` straight from `main`.
Work flows through [roll-flow](https://github.com/gignsky/roll-flow):
`roll/N-MMDD-slug` → `rolling` → `main` (config in `.roll-flow.toml`).

Hosting moved from GitHub Pages to Cloudflare Workers (static assets); the
runbook that got it there is [`CLOUDFLARE_MIGRATION.md`](CLOUDFLARE_MIGRATION.md).

## Layout

| Path                            | What it is                                               |
| ------------------------------- | -------------------------------------------------------- |
| `src/pages/`                    | The pages: `index.astro` (main page) and `support/index.astro` (the CashDesk remote-help page). Hand-authored markup with its `<style>`/`<script>` inline (`is:inline`), so the built HTML matches what was served before the port. |
| `public/`                       | Copied verbatim into the build: `_redirects` and `assets/` (optimized images). |
| `design/`                       | The original design source (`Cash Consulting Site.dc.html`), full-size assets, and the deploy handoff notes — kept as the design reference. |
| `flake.nix`                     | Builds the deployable site with `buildNpmPackage` (running `tidy` over every built page) and provides the dev shell. After changing `package-lock.json`, refresh `npmDepsHash` with `nix run nixpkgs#prefetch-npm-deps -- package-lock.json`. |
| `.roll-flow.toml`               | roll-flow config: mode `manage`, `roll/*` → `rolling` → `main`; the gates are `nix flake check` and `nix build .#site`. |
| `scripts/cloudflare-build.sh`   | What Cloudflare Workers Builds runs as its build command: `npm ci && npm run build`. |
| `.github/workflows/check.yml`   | PR gate: checks and builds the flake and uploads the built site as a downloadable artifact. |
| `dns/`                          | Cloudflare import file + step-by-step DNS instructions.  |
| `wrangler.jsonc`                | Cloudflare Workers static-assets config: serves `dist/`; its `beta` environment is the beta site. |
| `CLOUDFLARE_MIGRATION.md`       | The runbook used to move hosting from GitHub Pages to Cloudflare. |

## Local development

With [Nix](https://nixos.org) (flakes enabled):

```sh
nix develop            # dev shell: nodejs, python3, html-tidy, roll-flow
npm install
npm run dev            # Astro dev server, http://localhost:4321
npm run build          # static build into dist/

nix build .#site       # the Nix build (tidy-linted) at ./result
nix run                # preview the Nix build at http://localhost:8080
```

## Previewing before it ships

- **The beta site** — `beta.cashconsults.com` is the current state of the
  `rolling` branch, so a change can be seen before it is promoted to `main`
  (see *Beta site* below).
- **The real build** — the `site-preview` artifact on the **Build check**
  workflow run is the exact `nix build .#site` output. Download, unzip, and
  open `index.html` in a browser.

## Deployment

Cloudflare **Workers Builds** watches this repo. Every push to `main` runs
the dashboard's build command, `bash scripts/cloudflare-build.sh`
(`npm ci && npm run build`), then the deploy command, `npx wrangler deploy`,
which serves `dist/` as static assets as declared in `wrangler.jsonc`.
`dist/` is not committed, so the build command **must** be set in the
dashboard or the deploy has nothing to serve. The custom domain
`cashconsults.com` is bound to the Worker in the Cloudflare dashboard, and its
DNS records live in the same Cloudflare zone (see `dns/`).

### Beta site

`wrangler.jsonc` has an `env.beta` environment: the Worker
`cashconsults-website-beta` on `beta.cashconsults.com`, deployed with
`npx wrangler deploy --env beta` from a build of `rolling`, the same shape as
kottonmouth's and christina-website's. The production Worker is untouched by
it. What triggers that deploy lives outside the repo files (a Cloudflare
dashboard build project, or a workflow) and is described in the roll's report.

### Remote help page and the CashDesk download

`/support/` is the client-facing page for **CashDesk**, the branded remote
support client built in [`gignsky/cashdesk`](https://github.com/gignsky/cashdesk).
The site never hosts the binaries: `public/_redirects` sends
`/support/download` (Windows), `/support/download/linux` and
`/support/download/android` to that repo's *latest release* assets with a
302, so a new client release needs no site change at all.

Workers static assets read `public/_redirects` natively. If a preview
deployment ever stops honouring it, the fallback is a **Single Redirect
rule** on the `cashconsults.com` zone in the Cloudflare dashboard, with the
same three source → destination pairs.

### DNS

Everything DNS lives in [`dns/README.md`](dns/README.md):

- **`dns/cashconsults.com-github-pages.zone`** — the primary. Upload this in
  the Cloudflare dashboard (DNS → Records → Import and Export). It is
  **additive-only** and contains **no MX/TXT records, so it cannot affect
  email** — but read the manual pre-steps in `dns/README.md` first (old
  apex/`www` web records must be deleted by hand).
- **`dns/cashrealestateconsulting.com-redirect.zone`** and
  **`dns/drrupp.org-redirect.zone`** — proxied placeholder records for the
  redirect domains, which forward to `cashconsults.com` via a Cloudflare
  redirect rule (a GitHub Pages site can only carry one custom domain) —
  steps in the same file.
- `dns/exports/` — archived zone exports, kept as pre-change backups.
