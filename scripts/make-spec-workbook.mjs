// Writes the master Excel for the Update data page from the local private spec table.
//   npm run specs:workbook                         ->  src/data/private/Nakamura-Tome spec table (master).xlsx
//   npm run specs:workbook -- ja --out "Name.xlsx"  ->  src/data/private/Name.xlsx (headers: en or ja, default ja)
//   --version N --by Name                           ->  the version stamp on the "How to edit" sheet
// Upload that file on the site's Update data page (#/update), under "Replace the whole table".
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import writeXlsxFile from 'write-excel-file/node';
import { howToLines, sheetRows, SHEET_COLS, stampLine } from '../src/lib/specSheet.ts';

const dir = new URL('../src/data/private/', import.meta.url);
const data = JSON.parse(readFileSync(new URL('specTable.json', dir), 'utf8'));
const args = process.argv.slice(2);
const lang = args.includes('en') ? 'en' : 'ja';
const outName = args.includes('--out') ? args[args.indexOf('--out') + 1] : 'Nakamura-Tome spec table (master).xlsx';
const rows = sheetRows(data, lang);
const header = rows[0].map((h) => ({ value: h, fontWeight: 'bold', backgroundColor: '#E8F1EC', wrap: true }));
// The "How to edit" sheet, with the version stamp the Update data page reads back ("Version N · date · …").
// The version is --version N, or the one in specTable.json; without either the file has no stamp, and the
// page then asks the editor to check the changed rows carefully.
const version = args.includes('--version') ? Number(args[args.indexOf('--version') + 1]) : Number(data.version ?? 0);
const today = new Date().toISOString().slice(0, 10);
const stamp = version > 0 ? stampLine(version, today, args.includes('--by') ? args[args.indexOf('--by') + 1] : '', 'made from the local copy', lang) : lang === 'ja' ? '版：不明（ローカルのコピーから作成）' : 'Version: unknown (made from the local copy)';
const how = howToLines(stamp, lang);
const out = new URL(encodeURIComponent(outName), dir);
await (writeXlsxFile(
  [
    { sheet: 'Specs', data: [header, ...rows.slice(1)], columns: SHEET_COLS.map((c) => ({ width: c.w })), stickyRowsCount: 1 },
    { sheet: lang === 'ja' ? '更新方法' : 'How to edit', data: how, columns: [{ width: 140 }] },
  ],
  {},
)).toFile(fileURLToPath(out));
console.log(`Wrote ${fileURLToPath(out)} (${rows.length - 1} rows)`);
