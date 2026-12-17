/**
 * The spec table as an Excel workbook, for the Update data page.
 *
 * Data (what the site serves, see specSearch.decode): { cols: string[], rows: string[][], site, built, ... }
 * Workbook: sheet "Specs", one row per value, with readable column headers, plus "How to edit".
 *
 * Every row has a stable ID ("R00001"). A row's counterpart in the other-language manual is
 * stored as its ID ("Pair ID"), and the "other manual" text the page shows is rebuilt from that
 * row on every publish, so editing one value can never leave a stale copy behind.
 */

export interface SpecData {
  cols: string[];
  rows: string[][];
  site?: Record<string, string>;
  built?: string;
  version?: number;
  updated?: string;
}

/** Workbook columns: data key, English header, Japanese header, width. */
export const SHEET_COLS: { key: string; en: string; ja: string; w: number }[] = [
  { key: 'id', en: 'ID', ja: 'ID', w: 9 },
  { key: 'm', en: 'Machine', ja: '機種', w: 12 },
  { key: 'e', en: 'Edition / variant', ja: '版・仕様', w: 16 },
  { key: 'l', en: 'Language (en/ja)', ja: '言語 (en/ja)', w: 8 },
  { key: 'g', en: 'Group', ja: '分類', w: 18 },
  { key: 'i', en: 'Item', ja: '項目', w: 32 },
  { key: 'o', en: 'Option / column', ja: 'オプション・列', w: 14 },
  { key: 'v', en: 'Value', ja: '値', w: 22 },
  { key: 'u', en: 'Unit', ja: '単位', w: 10 },
  { key: 'r', en: 'Remarks', ja: '備考', w: 24 },
  { key: 'd', en: 'Document', ja: '資料番号', w: 13 },
  { key: 'p', en: 'Page', ja: 'ページ', w: 8 },
  { key: 's', en: 'Check status', ja: '確認状態', w: 8 },
  { key: 'pair', en: 'Pair ID (other-language row)', ja: '対応行ID（他言語）', w: 10 },
  { key: 'x', en: 'Other manual (filled in automatically)', ja: '他言語の取説（自動）', w: 30 },
  { key: 'c', en: 'Conflict note (EN)', ja: '相違メモ（英）', w: 30 },
  { key: 'cj', en: 'Conflict note (JA)', ja: '相違メモ（日）', w: 30 },
  { key: 'xs', en: 'Same value in another edition', ja: '他の版の同じ値', w: 20 },
  { key: 'upd', en: 'Last edited', ja: '最終編集日', w: 11 },
  { key: 'n', en: 'Check note', ja: '確認メモ', w: 30 },
];

export const STATUS_CODES: Record<string, { en: string; ja: string }> = {
  ej: { en: 'Same value in the English and Japanese manuals', ja: '英語版・日本語版の取説で同じ値' },
  tx: { en: 'Checked against the manual text (and the other manual’s matching row, where there is one)', ja: '取説の文字と照合（他言語の取説に対応する行があればその行とも）' },
  '2x': { en: 'Read twice from one manual', ja: '片方の取説から2通りで読み取り' },
  '2n': { en: 'Read twice from one manual (numbers)', ja: '片方の取説から2通りで読み取り（数値）' },
  '2l': { en: 'Read twice from one manual (label)', ja: '片方の取説から2通りで読み取り（項目名）' },
  eye: { en: 'Checked by eye on the page', ja: 'ページを目視で確認' },
  br: { en: 'From the sales catalog', ja: 'カタログから' },
  cf: { en: 'English and Japanese manuals disagree', ja: '英語版と日本語版で値が異なる' },
  ed: { en: 'Edited by staff (not re-checked against a manual)', ja: '社内で編集（取説とは未照合）' },
  cat: {
    en: 'From the General Catalog, the Options Guide or a published spec page (machine layout, options, catalog figures; not a manual)',
    ja: '総合カタログ・オプション説明書・公開されている仕様ページより（機械構成・オプション・カタログ値。取説ではない）',
  },
  dv: { en: 'Derived from the manual rows cited (see Remarks)', ja: '記載の取説の行から算出（備考参照）' },
};

/** Statuses of generated rows (scripts/make-config-rows.mjs): rows uploaded with them are not staff edits. */
export const GENERATED_STATUS = new Set(['cat', 'dv']);

/** Check note for a row added from a change sheet whose value was found on the cited PDF page. */
export const pdfCheckedNote = (date: string, doc: string, page: string) =>
  `Checked against the PDF (${doc} p.${page}) on ${date} / ${date} PDF（${doc} p.${page}）と照合`;

const OTHER = /^(.*) = (.*) \((\S+) p\.(.+)\)$/;
const str = (v: unknown) => (v === null || v === undefined ? '' : v instanceof Date ? v.toISOString().slice(0, 10) : String(v)).trim();

export type Rec = Record<string, string>;

export function toRecords(data: SpecData): Rec[] {
  return data.rows.map((r) => {
    const o: Rec = {};
    data.cols.forEach((c, i) => (o[c] = r[i] ?? ''));
    return o;
  });
}

export const idOf = (n: number) => `R${String(n).padStart(5, '0')}`;
export const idNum = (id: string) => (/^R(\d+)$/.exec(id) ? Number(id.slice(1)) : 0);
export const otherText = (p: Rec) => `${p.i} = ${p.v} (${p.d} p.${p.p})`;

/**
 * Give every record an ID, and turn "other manual" text into a Pair ID where the counterpart
 * can be found unambiguously. Records that already have IDs keep them.
 */
export function ensureIds(recs: Rec[]): Rec[] {
  let next = Math.max(0, ...recs.map((r) => idNum(r.id ?? ''))) + 1;
  for (const r of recs) if (!r.id) r.id = idOf(next++);
  if (recs.some((r) => r.pair)) return recs;

  // Index rows by doc|page|item|value.
  const byKey = new Map<string, Rec[]>();
  for (const r of recs) {
    const k = `${r.d}|${r.p}|${r.i}|${r.v}`;
    byKey.set(k, [...(byKey.get(k) ?? []), r]);
  }
  // Rows that point at the same target text are matched in order to the candidates that
  // point back at them.
  const groups = new Map<string, Rec[]>();
  for (const r of recs) {
    const m = r.x && OTHER.exec(r.x);
    if (!m) continue;
    const k = `${r.d}|${r.p}|${r.i}|${r.v}=>${m[3]}|${m[4]}|${m[1]}|${m[2]}`;
    groups.set(k, [...(groups.get(k) ?? []), r]);
  }
  for (const [k, mine] of groups) {
    const target = k.split('=>')[1];
    const cands = (byKey.get(target) ?? []).filter((c) => c.l !== mine[0].l && c.x === otherText(mine[0]));
    if (cands.length === mine.length) mine.forEach((r, i) => (r.pair = cands[i].id));
    else if (cands.length === 1) mine.forEach((r) => (r.pair = cands[0].id));
  }
  return recs;
}

// ---------------------------------------------------------------------------
// Workbook <-> records

export function sheetRows(data: SpecData, lang: 'en' | 'ja'): string[][] {
  const recs = ensureIds(toRecords(data));
  return [SHEET_COLS.map((c) => c[lang]), ...recs.map((r) => SHEET_COLS.map((c) => r[c.key] ?? ''))];
}

export interface SheetProblem {
  row: number; // Excel row number (1 = header)
  message: string;
}

/** Read the Specs sheet (headers in English or Japanese, any column order). */
export function parseSheet(table: unknown[][]): { recs: Rec[]; problems: SheetProblem[] } {
  const problems: SheetProblem[] = [];
  const head = (table[0] ?? []).map(str);
  const colIdx = new Map<string, number>();
  for (const c of SHEET_COLS) {
    const at = head.findIndex((h) => h === c.en || h === c.ja);
    if (at >= 0) colIdx.set(c.key, at);
  }
  for (const k of ['m', 'l', 'i', 'v', 'd', 'p']) {
    if (!colIdx.has(k)) {
      const c = SHEET_COLS.find((x) => x.key === k)!;
      problems.push({ row: 1, message: `Column "${c.en}" / 「${c.ja}」 is missing.` });
    }
  }
  if (problems.length) return { recs: [], problems };

  const recs: Rec[] = [];
  const seen = new Map<string, number>();
  table.slice(1).forEach((cells, i) => {
    const rowNo = i + 2;
    const r: Rec = {};
    for (const c of SHEET_COLS) r[c.key] = colIdx.has(c.key) ? str(cells[colIdx.get(c.key)!]) : '';
    for (const k of ['v', 'p', 'o']) {
      const raw = colIdx.has(k) ? cells[colIdx.get(k)!] : null;
      if (raw instanceof Date) problems.push({ row: rowNo, message: `Excel turned "${SHEET_COLS.find((c) => c.key === k)!.en}" into a date. Format the cell as Text and type it again. / 「${SHEET_COLS.find((c) => c.key === k)!.ja}」が日付に変換されています。セルを文字列にして入力し直してください。` });
    }
    if (SHEET_COLS.every((c) => !r[c.key])) return; // blank line
    r.l = r.l.toLowerCase();
    if (!r.m) problems.push({ row: rowNo, message: 'Machine is empty. / 機種が空です。' });
    if (r.l !== 'en' && r.l !== 'ja') problems.push({ row: rowNo, message: 'Language must be en or ja. / 言語は en か ja。' });
    if (!r.i) problems.push({ row: rowNo, message: 'Item is empty. / 項目が空です。' });
    if (!r.v) problems.push({ row: rowNo, message: 'Value is empty. / 値が空です。' });
    if (!r.d || !r.p) problems.push({ row: rowNo, message: 'Document and page are required. / 資料番号とページは必須です。' });
    if (r.s && !STATUS_CODES[r.s]) problems.push({ row: rowNo, message: `Unknown check status "${r.s}". / 確認状態「${r.s}」が不明です。` });
    if (r.id) {
      if (seen.has(r.id)) problems.push({ row: rowNo, message: `ID ${r.id} is also on row ${seen.get(r.id)}. / ID ${r.id} が重複しています。` });
      seen.set(r.id, rowNo);
    }
    recs.push(r);
  });
  const ids = new Map(recs.filter((r) => r.id).map((r) => [r.id, r]));
  recs.forEach((r) => {
    if (r.pair) {
      const p = ids.get(r.pair);
      if (!p) problems.push({ row: seen.get(r.id) ?? 0, message: `Pair ID ${r.pair} does not exist. / 対応行ID ${r.pair} がありません。` });
      else if (p.l === r.l) problems.push({ row: seen.get(r.id) ?? 0, message: `Pair ID ${r.pair} is in the same language. / 対応行が同じ言語です。` });
    }
  });
  return { recs, problems };
}

// ---------------------------------------------------------------------------
// Diff and compile

/** The fields that make up a row's content: a change in any of them is an edit. */
export const CONTENT = ['m', 'e', 'l', 'g', 'i', 'o', 'v', 'u', 'r', 'd', 'p'];

export interface Diff {
  added: Rec[];
  removed: Rec[];
  changed: { before: Rec; after: Rec; fields: string[] }[];
}

export function diff(before: Rec[], after: Rec[]): Diff {
  const old = new Map(before.map((r) => [r.id, r]));
  const out: Diff = { added: [], removed: [], changed: [] };
  const kept = new Set<string>();
  for (const r of after) {
    const b = r.id ? old.get(r.id) : undefined;
    if (!b) {
      out.added.push(r);
      continue;
    }
    kept.add(r.id);
    const fields = [...CONTENT, 's', 'pair', 'c', 'cj'].filter((k) => (b[k] ?? '') !== (r[k] ?? ''));
    if (fields.length) out.changed.push({ before: b, after: r, fields });
  }
  for (const b of before) if (!kept.has(b.id)) out.removed.push(b);
  return out;
}

/**
 * Build the data the site serves from edited records.
 * - New rows get IDs.
 * - A row whose content changed, and whose check status the editor did not change, becomes "ed"
 *   (edited, not re-checked) with today's date; its counterpart loses "same value in both".
 *   Generated rows (status cat or dv, written by scripts/make-config-rows.mjs) keep their status when they are
 *   new, and in a whole-table upload (trustGenerated): a master with new or regenerated configuration rows is not
 *   an edit by staff. A change sheet that changes a generated row makes it "ed" like any other.
 * - In a whole-table upload, a new row that comes with its own ID and a check status also keeps its status: it was
 *   added to the master by the scripts with the rows they checked (staff add rows with an empty ID, and those are "ed").
 * - "Other manual" text is rebuilt from each row's Pair ID.
 */
export function compile(prev: SpecData, recs: Rec[], today = new Date().toISOString().slice(0, 10), opts: { trustGenerated?: boolean } = {}): SpecData {
  const before = ensureIds(toRecords(prev));
  const old = new Map(before.map((r) => [r.id, r]));
  let next = Math.max(0, ...before.map((r) => idNum(r.id)), ...recs.map((r) => idNum(r.id ?? ''))) + 1;
  const out = recs.map((r) => ({ ...r }));
  const withId = new Set(out.filter((r) => r.id).map((r) => r.id));
  for (const r of out) if (!r.id) r.id = idOf(next++);
  const byId = new Map(out.map((r) => [r.id, r]));

  for (const r of out) {
    const b = old.get(r.id);
    const contentChanged = !b || CONTENT.some((k) => (b[k] ?? '') !== (r[k] ?? ''));
    const generated = GENERATED_STATUS.has(r.s ?? '') && (!b || opts.trustGenerated);
    const checkedNew = !b && opts.trustGenerated && withId.has(r.id) && !!r.s && r.s !== 'ed' && !!STATUS_CODES[r.s];
    if (contentChanged && !generated && !checkedNew && (!b || (b.s ?? '') === (r.s ?? ''))) {
      r.s = 'ed';
      r.upd = today;
      r.n = '';
      const p = r.pair && byId.get(r.pair);
      if (p && (p.s === 'ej' || p.s === 'tx')) p.s = '2x';
    }
  }
  for (const r of out) {
    const p = r.pair && byId.get(r.pair);
    r.x = p ? otherText(p) : r.pair ? '' : r.x ?? '';
  }

  const cols = [...SHEET_COLS.map((c) => c.key)];
  return {
    ...prev,
    cols,
    rows: out.map((r) => cols.map((c) => r[c] ?? '')),
  };
}

// ---------------------------------------------------------------------------
// The master workbook's "How to edit" sheet and its version stamp

/** Names of the sheet that carries the version stamp (English and Japanese downloads). */
export const STAMP_SHEETS = ['How to edit', '更新方法'];

/** "Version 4 · 2026-12-17 · updated by Shawn · note" (Japanese: "版 4 · …"). */
export function stampLine(v: number, date: string, by: string | undefined, note: string | undefined, lang: 'en' | 'ja'): string {
  return [lang === 'ja' ? `版 ${v}` : `Version ${v}`, date, by && (lang === 'ja' ? `更新者：${by}` : `updated by ${by}`), note].filter(Boolean).join(' · ');
}

const STAMP = /^\s*(?:Version|版)\s*(\d+)(?=\s|·|$)/i;

/**
 * The version a master workbook was made from: the "Version N" line of its "How to edit" / 更新方法 sheet
 * (any other sheet but Specs is searched too, in case it was renamed). null when there is none.
 */
export function readStamp(sheets: { sheet: string; data: unknown[][] }[]): number | null {
  const named = sheets.filter((s) => STAMP_SHEETS.includes(s.sheet.trim()));
  const others = sheets.filter((s) => !STAMP_SHEETS.includes(s.sheet.trim()) && s.sheet.trim() !== 'Specs');
  for (const s of [...named, ...others])
    for (const row of s.data.slice(0, 12))
      for (const c of row ?? []) {
        const m = STAMP.exec(str(c));
        if (m) return Number(m[1]);
      }
  return null;
}

/** The lines of the master's "How to edit" sheet; the stamp is the second line. */
export function howToLines(stamp: string, lang: 'en' | 'ja'): string[][] {
  const T = (en: string, ja: string) => [lang === 'ja' ? ja : en];
  return [
    T('The master spec table', '仕様表のマスター'),
    [stamp],
    [''],
    T('Spec Search reads the line above to see which version this file was made from. Keep this sheet and do not change it.', 'Spec Search は上の行で、このファイルがどの版から作られたかを確認します。このシートは残し、変更しないでください。'),
    T(
      'To update the table from a new manual: give this file and the manual PDF to Claude with the prompt on the How to update page, then upload the file Claude returns on the Update data page, under "Replace the whole table".',
      '新しい取説で仕様表を更新するとき：このファイルと取説のPDFを、「更新手順」ページのプロンプトと一緒に Claude に渡し、返ってきたファイルを「データ更新」ページの「表全体を置き換える」でアップロードします。',
    ),
    T('For a single fix, use a change sheet ("Apply a change sheet").', '1か所だけ直すときは、変更シート（「変更シートを適用」）を使います。'),
    T('Do not edit this file by hand. Keep it in 01_Active; when a newer master is downloaded, move this one to 04_Backup.', 'このファイルは手で編集しないでください。01_Active に置き、新しいマスターをダウンロードしたら、このファイルは 04_Backup に移します。'),
    T('Every publish is kept as a version and can be rolled back on the Update data page.', '公開のたびに版が保存され、「データ更新」ページで元に戻せます。'),
    [''],
    T('Check status codes (set by Spec Search; do not edit them)', '確認状態のコード（Spec Search が設定します。編集しないでください）'),
    ...Object.entries(STATUS_CODES).map(([k, v]) => [`${k}: ${lang === 'ja' ? v.ja : v.en}`]),
  ];
}
