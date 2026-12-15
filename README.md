# Nakamura-Tome Spec Search

An internal website for Nakamura-Tome staff. Type a machine and the spec you need ("WY-150V bar size", 「WY-150Vの棒材作業能力」) and it shows the row from the spec table of the customer manual, with the document number and page. It covers only those manual spec tables: for anything else (prices, lead times, internal data) it points to the internal spec sheets and the engineering team.

Pages: **Search** (`#/`), **Machines** (`#/machines`, every machine in the table with its full spec table), **Update data** (`#/update`) and **How to update** (`#/how-to-update`). The site opens in Japanese; the 日本語 | English switch changes it, and `?lang=en` before the `#` opens it in English.

It is a Vite + React + TypeScript app served by a Cloudflare Worker (`worker/index.ts`).

## The data is private

The spec table is **not in this repository** (the repository is public). It lives in Cloudflare Workers KV, in the namespace `nt-spec-search-data`, and the Worker serves it only after a shared password. The whole site is behind that password. Editors change the table on the Update data page; every publish is kept as a version and can be rolled back. A code deploy never touches the data.

## Setup

1. **GitHub secrets** (Settings > Secrets and variables > Actions):
   - `CLOUDFLARE_API_TOKEN`: a token made from the "Edit Cloudflare Workers" template;
   - `CLOUDFLARE_ACCOUNT_ID`: shown on the Cloudflare dashboard (Workers & Pages > Overview).
2. **First deploy:** push to `main` (or run the Deploy workflow by hand). `.github/workflows/deploy.yml` runs the tests, builds, finds or creates the KV namespace `nt-spec-search-data`, and runs `wrangler deploy`. The Worker is named `nt-spec-search`; its address is in the workflow summary. Without the two secrets the deploy is skipped with a warning.
3. **Passwords:** in the Cloudflare dashboard (Workers & Pages > nt-spec-search > Settings > Variables and secrets), add two secrets:
   - `SALES_PASSWORD` opens the site;
   - `EDITOR_PASSWORD` also opens Update data.

   Changing a password logs out everyone who used the old one.
4. **Load the data:** open `/#/update`, enter the editor password, and under "Replace the whole table (advanced)" upload the master Excel file (`Nakamura-Tome spec table (master).xlsx`), check the preview and publish.

## Everyday updates

Staff change the table with **change sheets** (`src/lib/changeSheet.ts`): a small Excel file, sheet "Changes", one row per Change, Add or Remove. The Update data page applies it to the current table, checks the values against the manual PDFs attached with it (`src/lib/pdfCheck.ts`, pdf.js loaded on that page only), shows every change, and after publishing downloads the new master Excel. Every publish and rollback records who did it. The How to update page (`#/how-to-update`) explains the process for staff, with the prompt for filling a sheet from a new manual with Genspark or another assistant.

## Local development

Keep a local copy of the private files in `src/data/private/` (git-ignored): `specTable.json`, the master Excel file, and the private accuracy tests with their fixture.

```bash
npm install
npm run dev              # http://localhost:5173, reads src/data/private/specTable.json
npm test                 # all tests; the private ones run only where src/data/private/ exists
npm run lint
npm run build            # production build into dist/ (no spec data in it)
npm run build:offline    # "Spec Search (offline).html": one file WITH the data embedded, internal use only
npm run specs:workbook   # writes the master Excel from src/data/private/specTable.json
npm run specs:templates  # writes the shared-folder files (change-sheet template, README, prompts) to src/data/private/templates/
```

To try the Worker locally, add a `.dev.vars` file (git-ignored) with `SALES_PASSWORD=...` and `EDITOR_PASSWORD=...`, give the KV binding in a local copy of `wrangler.jsonc` an `"id"`, run `npm run build`, then `npx wrangler dev`.
