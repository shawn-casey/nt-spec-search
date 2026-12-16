// Writes the master Excel for the Update data page from the local private spec table.
//   npm run specs:workbook                         ->  src/data/private/Nakamura-Tome spec table (master).xlsx
//   npm run specs:workbook -- ja --out "Name.xlsx"  ->  src/data/private/Name.xlsx (headers: en or ja, default ja)
// Upload that file on the site's Update data page (#/update), under "Replace the whole table".
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import writeXlsxFile from 'write-excel-file/node';
import { sheetRows, SHEET_COLS, STATUS_CODES } from '../src/lib/specSheet.ts';

const dir = new URL('../src/data/private/', import.meta.url);
const data = JSON.parse(readFileSync(new URL('specTable.json', dir), 'utf8'));
const args = process.argv.slice(2);
const lang = args.includes('en') ? 'en' : 'ja';
const outName = args.includes('--out') ? args[args.indexOf('--out') + 1] : 'Nakamura-Tome spec table (master).xlsx';
const rows = sheetRows(data, lang);
const header = rows[0].map((h) => ({ value: h, fontWeight: 'bold', backgroundColor: '#E8F1EC', wrap: true }));
const how = [
  ['How to update the spec table / 仕様表の更新方法'],
  [''],
  ['1. Edit the "Specs" sheet. One row is one value. / 「Specs」シートを編集します。1行が1つの値です。'],
  ['2. Change a value: edit Value (and Unit or Remarks). Keep the ID. / 値の変更：「値」（必要なら「単位」「備考」）を書き換え、IDはそのまま。'],
  ['3. Add a value: add a row with an empty ID. Machine, Language (en/ja), Item, Value, Document and Page are required. / 追加：IDを空欄にして行を追加。機種・言語・項目・値・資料番号・ページは必須。'],
  ['4. Remove a value: delete its row. / 削除：その行を削除。'],
  ['5. The same value in the other-language manual is the row named in Pair ID; change it too. / 他言語の取説の同じ値は「対応行ID」の行です。そちらも変更してください。'],
  ['6. Save as .xlsx and upload it on the Update data page. You see every change before it is published. / .xlsxで保存し「データ更新」ページでアップロード。公開前に全変更を確認できます。'],
  [''],
  ['Check status codes / 確認状態のコード'],
  ...Object.entries(STATUS_CODES).map(([k, v]) => [`${k}: ${v.en} / ${v.ja}`]),
];
const out = new URL(encodeURIComponent(outName), dir);
await (writeXlsxFile(
  [
    { sheet: 'Specs', data: [header, ...rows.slice(1)], columns: SHEET_COLS.map((c) => ({ width: c.w })), stickyRowsCount: 1 },
    { sheet: 'How to edit', data: how, columns: [{ width: 140 }] },
  ],
  {},
)).toFile(fileURLToPath(out));
console.log(`Wrote ${fileURLToPath(out)} (${rows.length - 1} rows)`);
