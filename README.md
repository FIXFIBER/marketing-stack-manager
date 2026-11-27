# StackLedger - Marketing Stack Manager

A web app where marketing professionals record their role and every software/tool they use for daily work.

## Live app

https://fixfiber.github.io/marketing-stack-manager/

## Architecture

- **Frontend:** no-build static SPA (HTML/CSS/JS) hosted on GitHub Pages from `/docs`
- **Branding:** MOA Professional Institute (MPVTL), official logo served from `docs/assets/mpvtl-logo.png`
- **Backend / database:** Google Apps Script web app; Google Sheet is the database
- **Registration:** full name, email, free-text role (user types their own), locked company (MPVTL)
- **Admin:** "Marketing Technician" is a protected admin role. It cannot be self-claimed; unlocking requires a private server-side key entered in the Admin tab. Admin sees every user and every tool across all roles.
- **Feedback:** every action button disables and shows a "Working..." spinner while the request runs
- **Transport:** cross-origin GET to `/exec` with `action` + `data` params (CORS-safe)
- **Sheet ID:** `1DIMkQMNBLvKoHhRbaUS1rAXvPA9HnT1oXEqr-twdt6M`
- **GAS script ID:** `1cWmAb8d_Qeq5Zid_Hi6wEPa3gLqf8ovK24fi4Xtmb9wjFJquU8mMOISa`
- **Exec URL:** stored in `docs/config.js`

## Repo layout

- `docs/` - static frontend served by GitHub Pages
- `gas/` - Apps Script backend (`Code.gs`, `appsscript.json`, `.clasp.json`)
- `scripts/verify_gas.cjs` - ad-hoc VM verification of backend actions

## Features

- Profile with role (13 marketing roles + custom)
- 50-tool seeded catalog across 21 categories
- Add tools from catalog or add custom tools
- Stack table with status, cost, seats, notes
- Bulk filtering by search, category and status
- Discover view with catalog search
- Export to CSV, JSON or Markdown
- All data persisted to the Google Sheet, read live on every load

## Verification

- Backend: `node scripts/verify_gas.cjs` (21/21 checks passed)
- Live: GitHub Pages origin loads, profile save and tool add persisted through reload

## Deploy changes

Frontend:
```bash
git add docs && git commit -m "..." && git push
```

Backend:
```bash
cd gas
clasp push --force
clasp version "message"
clasp deploy -V <new-version> --description "message"
```

If the exec URL changes, update `docs/config.js` and push again.
