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
4. **Load the data:** open `/#/update`, enter the editor password, and under "Replace the whole table" upload the latest master Excel file (now `Nakamura-Tome spec table (master) v3.xlsx`: manual spec tables, machine configuration, installation conditions and NC specifications), check the preview and publish. The first load takes the file as it is, statuses included.

## Machine configuration rows

Besides the manual spec tables, the table holds generated rows (`scripts/make-config-rows.mjs`), each in English and Japanese, linked by Pair ID:

- **Machine configuration / 機械構成** (status `cat`): for every machine and spec, the layout, the number of turrets / tool units, each unit's position (upper/lower, left/right as seen from the front, type, channel, axes), spindles, channels, Y axis per turret, right-spindle X travel, tailstock and B axis / ATC; per machine, the tailstock types and parts catchers of the Options Guide. Sources: General Catalog E0701 (with pages), Options Guide Ver.4.0, or the product or distributor page for machines newer than the catalog.
- **Derived** (status `dv`): live tooling and on which turret, and the total of the turrets' tool stations, only where they follow from the manual rows (cited) and the layout.
- **Catalog specifications / カタログ仕様** (status `cat`): max. turning diameter and length, bar capacity and chuck size, only for machines with no manual table here.

The search answers configuration questions ("how many turrets on the WY-150V", 「WY-150Vの上タレットは右？左？」, "does the SC-100 have a tailstock") from these rows only, and never uses them for any other question. To regenerate them from the machine layout data (a sibling repository) and write a new master Excel:

```bash
npm run specs:config -- ../nakamura-tome-learning-center --write
npm run specs:workbook -- ja --out "Nakamura-Tome spec table (master) with configuration.xlsx"
```

Then upload the master under "Replace the whole table". A new row with status `cat` whose document is the General Catalog, the Options Guide or a web page keeps `cat`; any other new or changed row becomes `ed` (see below). Replacing the whole table drops anything published since the master was made; the page warns about that (see below), but do it only when the master is up to date.

## Installation conditions and NC specifications

The table also holds rows read from the manuals' installation and NC chapters (operation and maintenance manuals), each cited with its document and page:

- **Installation conditions / 設置条件**: power supply and kVA per spindle motor combination, required current per supply voltage, breaker, power and grounding cable sizes, short-circuit breaking capacity, voltage fluctuation, the optional transformer, compressor and shop air pressures, air flow and quality, ambient temperature and humidity, floor vibration and soil bearing capacity.
- **NC specifications / NC装置仕様**: the NC model, controlled and simultaneously controlled axes, least input and command increments, program storage and registerable programs, display, I/O interface, position encoders, and the NC unit's own enclosure and environment limits.
- **Spindle–motor combinations / 主軸・モータ組み合わせ**.

They are not a manual spec table: a machine with only these rows (AS-200, SC-200II, NTY3-100V) still shows "no manual spec table yet" for anything else. The search answers the machine installation temperature, humidity and floor vibration from the installation rows and shows the NC unit's own limit beside them, never as the answer unless the question names the NC unit. A voltage ("200V current") or spindle size ("combination φ65") in the question picks the option lines.

## Everyday updates

The usual way (How to update page, `#/how-to-update`): staff give their company Claude the current master Excel and a new manual PDF with the prompt in `src/lib/aiPrompt.ts`, and upload the master it returns on the Update data page under **Replace the whole table**, with the manual PDFs. `src/lib/wholeTable.ts` compares it with the live table:

- The site decides the check status. A new row, or one whose content changed (machine, edition, language, group, item, option, value, unit, remarks, document or page), becomes `ed` with today's date, whatever the file says; if it solidly passes the PDF check (`src/lib/pdfCheck.ts`) it becomes `2x` with the check note. A row whose only change is its Check status keeps the live status and is listed as "status change ignored"; `cf` is taken only with a conflict note. Unchanged rows keep their live status, date and check note, and the counterpart of a changed row loses `ej` / `tx`.
- The master's "How to edit" (更新方法) sheet says which version it was made from ("Version N · date · …"). When N is older than the live version, `src/lib/staleBase.ts` walks the versions since N (`GET /api/admin/version?v=N`, editors only; the Worker keeps the last 30) and lists, in red, the rows the upload would put back to their old state; publishing then needs the "I want to undo those changes" tick. Without a stamp, an amber note asks the editor to check the changed rows, and rows changed by recent versions are listed.
- ⚠ rows (not found on their PDF page) need the "publish anyway" tick.

For a single fix staff use a **change sheet** (`src/lib/changeSheet.ts`): a small Excel file, sheet "Changes", one row per Change, Add or Remove, applied to the current table and checked against the attached PDFs the same way.

Nothing downloads by itself after a publish or rollback: the success panel offers "Download the new master" (for 01_Active, and the Claude Project), and "Download the master Excel" is always there. Every publish and rollback records who did it.

## Local development

Keep a local copy of the private files in `src/data/private/` (git-ignored): `specTable.json`, the master Excel file, and the private accuracy tests with their fixture.

```bash
npm install
npm run dev              # http://localhost:5173, reads src/data/private/specTable.json
npm test                 # all tests; the private ones run only where src/data/private/ exists
npm run lint
npm run build            # production build into dist/ (no spec data in it)
npm run build:offline    # "Spec Search (offline).html": one file WITH the data embedded, internal use only
npm run specs:workbook   # writes the master Excel from src/data/private/specTable.json (--version N: its version stamp)
npm run specs:templates  # writes the shared-folder files (change-sheet template, README, Claude prompts) to src/data/private/templates/
```

To try the Worker locally, add a `.dev.vars` file (git-ignored) with `SALES_PASSWORD=...` and `EDITOR_PASSWORD=...`, give the KV binding in a local copy of `wrangler.jsonc` an `"id"`, run `npm run build`, then `npx wrangler dev -c <that copy>`. The Worker's own tests (`worker/index.test.ts`) run with `npm test`, on an in-memory KV.
