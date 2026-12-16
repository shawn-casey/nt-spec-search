/**
 * Change sheets: the everyday way to update the spec table.
 *
 * Instead of editing the whole 13,000-row table, staff fill a small Excel file (sheet "Changes"),
 * one row per change:
 *   Change  a value of an existing row (found by ID, or by Machine + Language + Item + Option + Document)
 *   Add     a new row (Machine, Language, Item, Value, Document and Page are required)
 *   Remove  an existing row (by ID or the same key)
 * The sheet is applied to the current data through compile() in specSheet.ts, so edited rows are
 * marked "ed" with the date and the other-language links stay consistent.
 */
import { docKind, norm } from './specSearch.ts';
import { compile, ensureIds, pdfCheckedNote, toRecords, type Rec, type SheetProblem, type SpecData } from './specSheet.ts';

export const CHANGE_SHEET = 'Changes';

export type Action = 'change' | 'add' | 'remove';

/** Change-sheet columns: key, English and Japanese header, width, other accepted header names. */
export const CHANGE_COLS: { key: string; en: string; ja: string; w: number; alias?: string[] }[] = [
  { key: 'act', en: 'Action', ja: '操作', w: 12 },
  { key: 'id', en: 'ID', ja: 'ID', w: 9 },
  { key: 'm', en: 'Machine', ja: '機種', w: 12 },
  { key: 'e', en: 'Edition', ja: '版・仕様', w: 10, alias: ['Edition / variant'] },
  { key: 'l', en: 'Language (en/ja)', ja: '言語 (en/ja)', w: 9, alias: ['Language', '言語'] },
  { key: 'g', en: 'Group', ja: '分類', w: 18 },
  { key: 'i', en: 'Item', ja: '項目', w: 30 },
  { key: 'o', en: 'Option', ja: 'オプション・列', w: 14, alias: ['Option / column', 'オプション'] },
  { key: 'v', en: 'Value', ja: '値', w: 20 },
  { key: 'u', en: 'Unit', ja: '単位', w: 10 },
  { key: 'r', en: 'Remarks', ja: '備考', w: 22 },
  { key: 'd', en: 'Document', ja: '資料番号', w: 13 },
  { key: 'p', en: 'Page', ja: 'ページ', w: 8 },
  { key: 'why', en: 'Reason / source', ja: '理由・出典', w: 30, alias: ['Reason', '理由', 'Source', '出典'] },
  { key: 'by', en: 'Requested by', ja: '依頼者', w: 14 },
];

/** The fields a change sheet can set on a spec row. */
export const FIELDS = ['m', 'e', 'l', 'g', 'i', 'o', 'v', 'u', 'r', 'd', 'p'];
const REQUIRED_ADD = ['m', 'l', 'i', 'v', 'd', 'p'];
const colOf = (k: string) => CHANGE_COLS.find((c) => c.key === k)!;
const both = (k: string) => `"${colOf(k).en}" / 「${colOf(k).ja}」`;

export interface ChangeRow {
  row: number; // Excel row number
  action: Action | 'none';
  f: Rec; // the cells, by key (FIELDS + id, why, by)
}

/** Something worth knowing that does not stop the sheet. */
export interface ChangeNote {
  row: number;
  message: string;
}

export interface ParsedChanges {
  rows: ChangeRow[];
  problems: SheetProblem[];
  notes: ChangeNote[];
}

const cell = (v: unknown) => (v === null || v === undefined ? '' : String(v instanceof Date ? v.toISOString().slice(0, 10) : v)).replace(/\r\n?/g, '\n').trim();
const squash = (s: string) => s.normalize('NFKC').toLowerCase().replace(/[\s_]/g, '');
/** Key text: case, width, spaces and PDF hyphenation do not matter ("diame- ter" = "diameter"). */
export const keyText = (s: string) => norm(s ?? '').replace(/\s+/g, '');

const CJK = '[\\u3000-\\u30ff\\u3400-\\u9fff\\uff66-\\uff9f]';
// a space between Japanese and Japanese, a letter or a digit ("2 点支持", "NC 制御", "トルク 856"); not before φ or brackets
const AROUND_CJK = new RegExp(`(?<=${CJK}) +(?=${CJK}|[A-Za-z0-9])|(?<=[A-Za-z0-9]) +(?=${CJK})`, 'g');
/**
 * The table's way of writing text, so new rows look like the rest: full-width letters, digits and
 * symbols as normal ones (＋ -> +, ～ -> ~), ϕ -> φ, one space at most, and no spaces next to
 * Japanese ("2 点支持" -> "2点支持"; PDF text often has such gaps). Nothing else changes.
 */
export function tidyCell(s: string): string {
  return (s ?? '')
    .replace(/[\uff01-\uff5e]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0))
    .replace(/[\u301c\u223c]/g, '~')
    .replace(/\u03d5/g, 'φ')
    .replace(/\uff65/g, '・')
    .replace(/\s*\n\s*/g, ' ')
    .replace(/[ \t\u3000]+/g, ' ')
    .replace(AROUND_CJK, '')
    .trim();
}

/** Clearing a field in a Change row: type (blank) or （空欄）. */
const CLEAR = new Set(['(blank)', '(empty)', '(空欄)', '(空白)']);
const isClear = (v: string) => CLEAR.has(v.normalize('NFKC').toLowerCase().replace(/\s/g, ''));

function headerNames(c: (typeof CHANGE_COLS)[number]): string[] {
  return [c.en, c.ja, `${c.en}/${c.ja}`, `${c.en} / ${c.ja}`, ...(c.alias ?? [])].map(squash);
}

function readAction(raw: string): Action | 'none' | 'example' | null {
  const s = squash(raw);
  if (!s) return 'none';
  if (/example|記入例|^例/.test(s)) return 'example';
  const words = s.split(/[/／・,、]/).filter(Boolean);
  const kinds = new Set(
    words.map((w) => (['change', 'edit', 'update', '変更', '修正'].includes(w) ? 'change' : ['add', 'new', '追加', '新規'].includes(w) ? 'add' : ['remove', 'delete', '削除'].includes(w) ? 'remove' : 'x')),
  );
  return kinds.size === 1 && !kinds.has('x') ? ([...kinds][0] as Action) : null;
}

function readLang(raw: string): string {
  const s = squash(raw);
  if (['en', 'english', '英', '英語', 'e'].includes(s)) return 'en';
  if (['ja', 'jp', 'japanese', '日', '日本語', 'j'].includes(s)) return 'ja';
  return s;
}

/** Read the Changes sheet (headers in English, Japanese or both; any column order; a title row above is fine). */
export function parseChangeSheet(table: unknown[][]): ParsedChanges {
  const problems: SheetProblem[] = [];
  const notes: ChangeNote[] = [];
  let headAt = -1;
  let colIdx = new Map<string, number>();
  for (let r = 0; r < Math.min(table.length, 10) && headAt < 0; r++) {
    const head = (table[r] ?? []).map((v) => squash(cell(v)));
    const found = new Map<string, number>();
    for (const c of CHANGE_COLS) {
      const names = headerNames(c);
      const at = head.findIndex((h) => names.includes(h));
      if (at >= 0) found.set(c.key, at);
    }
    if (found.has('act') && found.has('i')) {
      headAt = r;
      colIdx = found;
    }
  }
  if (headAt < 0) {
    problems.push({ row: 1, message: `No header row with ${both('act')} and ${both('i')} was found. Use the change-sheet template. / 見出し行（「操作」「項目」など）が見つかりません。変更シートのテンプレートを使ってください。` });
    return { rows: [], problems, notes };
  }
  for (const k of ['m', 'l', 'v', 'd', 'p']) {
    if (!colIdx.has(k)) problems.push({ row: headAt + 1, message: `Column ${both(k)} is missing. / 列「${colOf(k).ja}」がありません。` });
  }
  if (problems.length) return { rows: [], problems, notes };

  const rows: ChangeRow[] = [];
  let examples = 0;
  table.slice(headAt + 1).forEach((cells, i) => {
    const rowNo = headAt + i + 2;
    const f: Rec = {};
    for (const c of CHANGE_COLS) f[c.key] = colIdx.has(c.key) ? cell(cells[colIdx.get(c.key)!]) : '';
    if (CHANGE_COLS.every((c) => !f[c.key])) return; // blank line
    const act = readAction(f.act);
    if (act === 'example') {
      examples++;
      return;
    }
    for (const k of ['v', 'p', 'o', 'id']) {
      const raw = colIdx.has(k) ? cells[colIdx.get(k)!] : null;
      if (raw instanceof Date)
        problems.push({
          row: rowNo,
          message: `Excel turned ${both(k)} into a date. Format the cell as Text and type it again. / 「${colOf(k).ja}」が日付に変換されています。セルを文字列にして入力し直してください。`,
        });
    }
    if (act === null) {
      problems.push({ row: rowNo, message: `Action "${f.act}" is not Change, Add or Remove. / 操作「${f.act}」は 変更・追加・削除 のどれでもありません。` });
      return;
    }
    if (f.l) f.l = readLang(f.l);
    rows.push({ row: rowNo, action: act, f });
  });
  if (examples) notes.push({ row: 0, message: `${examples} example row(s) were skipped. / 記入例の行（${examples}行）は読み飛ばしました。` });
  return { rows, problems, notes };
}

// ---------------------------------------------------------------------------
// Applying a sheet

export interface Applied {
  row: number; // Excel row of the change sheet
  action: Action;
  id: string;
  machine: string;
  before?: Rec; // as it was (change, remove)
  after?: Rec; // as it will be (change, add), after compile
  fields: string[]; // fields that change (change), all filled fields (add)
  why: string;
  by: string;
}

/** Result of checking one row against a PDF (see pdfCheck.ts); only `solid` matters here. */
export interface RowCheckResult {
  mark: 'ok' | 'warn' | 'none';
  solid: boolean;
  doc?: string;
  page?: string;
}

export interface ApplyResult {
  next: SpecData | null; // null when there are problems
  problems: SheetProblem[];
  notes: ChangeNote[];
  applied: Applied[];
  /** Rows changed only as a side effect (their pair lost "same in both"), by ID. */
  touched: string[];
}

const idOf = (n: number) => `R${String(n).padStart(5, '0')}`;
const idNum = (id: string) => (/^R(\d+)$/.exec(id) ? Number(id.slice(1)) : 0);
const keyOf = (r: Rec) => [r.m, r.l, r.i, r.o, r.d].map(keyText).join('|');
const describe = (f: Rec) => [f.m, f.l, f.i, f.o, f.d].filter(Boolean).join(' · ');

/**
 * Apply change-sheet rows to the current data. Nothing is applied when any row has a problem.
 * `checks` (by change-sheet row) upgrades a new row to "2x" with a check note when its value was
 * solidly found on the cited PDF page.
 */
export function applyChanges(current: SpecData, rows: ChangeRow[], opts: { today?: string; checks?: Map<number, RowCheckResult> } = {}): ApplyResult {
  const today = opts.today ?? new Date().toISOString().slice(0, 10);
  const problems: SheetProblem[] = [];
  const notes: ChangeNote[] = [];
  const recs = ensureIds(toRecords(current)).map((r) => ({ ...r }));
  const byId = new Map(recs.map((r) => [r.id, r]));
  const byKey = new Map<string, Rec[]>();
  for (const r of recs) byKey.set(keyOf(r), [...(byKey.get(keyOf(r)) ?? []), r]);
  const original = new Map(recs.map((r) => [r.id, { ...r }]));
  const used = new Map<string, number>(); // id -> sheet row that changes or removes it
  const removed = new Set<string>();
  const adds: { row: ChangeRow; rec: Rec }[] = [];
  const applied: Applied[] = [];
  const P = (row: number, en: string, ja: string) => problems.push({ row, message: `${en} / ${ja}` });

  /** The one row a Change or Remove means, or a problem. */
  const target = (c: ChangeRow): Rec | null => {
    const f = c.f;
    if (f.id) {
      const r = byId.get(f.id.toUpperCase());
      if (!r) {
        P(c.row, `ID ${f.id} is not in the current table.`, `ID ${f.id} は現在の表にありません。`);
        return null;
      }
      if (f.m && keyText(f.m) !== keyText(r.m)) {
        P(c.row, `ID ${r.id} is a ${r.m} row, not ${f.m}. Check the ID.`, `ID ${r.id} は ${r.m} の行で、${f.m} ではありません。IDを確認してください。`);
        return null;
      }
      if (f.l && f.l !== r.l && c.action === 'remove') {
        P(c.row, `ID ${r.id} is a ${r.l} row, not ${f.l}. Check the ID.`, `ID ${r.id} は ${r.l} の行です。IDを確認してください。`);
        return null;
      }
      return r;
    }
    const missing = ['m', 'l', 'i', 'd'].filter((k) => !f[k]);
    if (missing.length) {
      P(
        c.row,
        `Without an ID, the row is found by Machine, Language, Item, Option and Document; ${missing.map((k) => colOf(k).en).join(', ')} is empty.`,
        `IDが空の場合は 機種・言語・項目・オプション・資料番号 で行を探します。${missing.map((k) => colOf(k).ja).join('・')}が空です。`,
      );
      return null;
    }
    let found = (byKey.get(keyOf(f)) ?? []).filter((r) => !removed.has(r.id));
    // Several rows share the key (e.g. the same item in two groups): Edition, Group and Page narrow it down.
    for (const k of ['e', 'g', 'p']) {
      if (found.length > 1 && f[k]) {
        const narrower = found.filter((r) => keyText(r[k]) === keyText(f[k]));
        if (narrower.length) found = narrower;
      }
    }
    if (found.length === 1) return found[0];
    if (!found.length)
      P(c.row, `No row matches ${describe(f)}. Check the spelling, or use the ID ("Download this machine's rows" shows it).`, `${describe(f)} に一致する行がありません。表記を確認するか、IDを使ってください（「この機種の行をダウンロード」で確認できます）。`);
    else
      P(
        c.row,
        `${found.length} rows match ${describe(f)} (${found.map((r) => r.id).slice(0, 6).join(', ')}). Use the ID to say which one.`,
        `${describe(f)} に一致する行が${found.length}行あります（${found.map((r) => r.id).slice(0, 6).join('、')}）。IDで指定してください。`,
      );
    return null;
  };

  const claim = (c: ChangeRow, r: Rec) => {
    if (used.has(r.id)) {
      P(c.row, `Row ${used.get(r.id)} already changes or removes ${r.id}. Put each row's changes on one line.`, `${used.get(r.id)}行目ですでに ${r.id} を変更・削除しています。1つの行の変更は1行にまとめてください。`);
      return false;
    }
    used.set(r.id, c.row);
    return true;
  };

  for (const c of rows) {
    const f = c.f;
    if (f.l && f.l !== 'en' && f.l !== 'ja') P(c.row, `Language must be en or ja, not "${f.l}".`, `言語は en か ja です（「${f.l}」）。`);

    if ((c.action === 'add' || c.action === 'change') && /(^|[^A-Za-z])CHECK([^A-Za-z]|$)/.test(f.r ?? '')) {
      P(c.row, 'Remarks says CHECK: look at the manual page, correct the row, and delete CHECK.', '備考に CHECK があります。取説のページを見て行を直し、CHECK を消してください。');
      continue;
    }

    if (c.action === 'none') {
      // A row without an Action is skipped only when it is an unchanged copy of a current row
      // (for example from "Download this machine's rows").
      const r = f.id ? byId.get(f.id.toUpperCase()) : undefined;
      const same = r && FIELDS.every((k) => !f[k] || f[k] === r[k]);
      if (!same) P(c.row, 'Action is empty. Write Change, Add or Remove.', '操作が空です。変更・追加・削除のどれかを入力してください。');
      continue;
    }

    if (c.action === 'add') {
      const missing = REQUIRED_ADD.filter((k) => !f[k]);
      if (missing.length) {
        P(c.row, `A new row needs ${missing.map((k) => colOf(k).en).join(', ')}.`, `追加する行には ${missing.map((k) => colOf(k).ja).join('・')} が必要です。`);
        continue;
      }
      if (f.id) {
        P(c.row, `Leave ID empty for a new row (${f.id} is filled in).`, `追加する行のIDは空欄にしてください（${f.id} が入っています）。`);
        continue;
      }
      if (FIELDS.some((k) => isClear(f[k]))) {
        P(c.row, '(blank) is only for clearing a field in a Change row.', '（空欄）は「変更」の行で項目を消すときだけ使います。');
        continue;
      }
      const kind = docKind(f.d);
      if ((kind === 'en' || kind === 'ja') && (f.l === 'en' || f.l === 'ja') && kind !== f.l)
        P(c.row, `Document ${f.d} is ${kind === 'ja' ? 'a Japanese' : 'an English'} manual, but Language is ${f.l}.`, `資料番号 ${f.d} は${kind === 'ja' ? '日本語' : '英語'}版の取説ですが、言語が ${f.l} です。`);
      const rec: Rec = {};
      for (const k of FIELDS) rec[k] = k === 'd' || k === 'l' ? (f[k] ?? '') : tidyCell(f[k] ?? '');
      const dup = (byKey.get(keyOf(rec)) ?? []).find((r) => !removed.has(r.id) && FIELDS.every((k) => keyText(r[k]) === keyText(rec[k])));
      if (dup) {
        P(c.row, `This row is already in the table as ${dup.id}.`, `この行はすでに ${dup.id} として表にあります。`);
        continue;
      }
      const twin = adds.find((a) => FIELDS.every((k) => keyText(a.rec[k]) === keyText(rec[k])));
      if (twin) notes.push({ row: c.row, message: `Same as row ${twin.row.row}; both are added. / ${twin.row.row}行目と同じ内容です（両方追加します）。` });
      adds.push({ row: c, rec });
      continue;
    }

    const r = target(c);
    if (!r || !claim(c, r)) continue;

    if (c.action === 'remove') {
      removed.add(r.id);
      applied.push({ row: c.row, action: 'remove', id: r.id, machine: r.m, before: original.get(r.id), fields: [], why: f.why, by: f.by });
      continue;
    }

    // change
    const fields: string[] = [];
    let bad = false;
    for (const k of FIELDS) {
      const v = f[k];
      if (!v) continue;
      if (isClear(v)) {
        if (REQUIRED_ADD.includes(k)) {
          P(c.row, `${colOf(k).en} cannot be cleared.`, `${colOf(k).ja}は空にできません。`);
          bad = true;
        } else if (r[k]) {
          r[k] = '';
          fields.push(k);
        }
        continue;
      }
      const nv = k === 'd' || k === 'l' ? v : tidyCell(v);
      if (nv !== (r[k] ?? '')) {
        r[k] = nv;
        fields.push(k);
      }
    }
    if (bad) continue;
    if (!fields.length) {
      notes.push({ row: c.row, message: `${r.id} already has these values; nothing to change. / ${r.id} はすでにこの値です（変更なし）。` });
      continue;
    }
    applied.push({ row: c.row, action: 'change', id: r.id, machine: r.m, before: original.get(r.id), fields, why: f.why, by: f.by });
  }

  if (problems.length) return { next: null, problems, notes, applied: [], touched: [] };

  // Removed rows: their pair loses the link (and "same in both").
  const touched = new Set<string>();
  for (const r of recs) {
    if (r.pair && removed.has(r.pair) && !removed.has(r.id)) {
      r.pair = '';
      r.x = '';
      if (r.s === 'ej' || r.s === 'tx') r.s = '2x';
      touched.add(r.id);
    }
  }
  let out = recs.filter((r) => !removed.has(r.id));

  // New rows get IDs now, and go after the last row of the same machine and document (or the same machine).
  let next = Math.max(0, ...recs.map((r) => idNum(r.id))) + 1;
  for (const a of adds) {
    a.rec.id = idOf(next++);
    let at = -1;
    for (let i = out.length - 1; i >= 0 && at < 0; i--) if (out[i].m === a.rec.m && out[i].d === a.rec.d) at = i;
    for (let i = out.length - 1; i >= 0 && at < 0; i--) if (out[i].m === a.rec.m) at = i;
    out = at < 0 ? [...out, a.rec] : [...out.slice(0, at + 1), a.rec, ...out.slice(at + 1)];
  }

  const compiled = compile(current, out, today);
  const final = toRecords(compiled);
  const finalById = new Map(final.map((r) => [r.id, r]));

  // A new row whose value was found on the cited PDF page: read twice (by the editor and by the check).
  for (const a of adds) {
    const ck = opts.checks?.get(a.row.row);
    const r = finalById.get(a.rec.id)!;
    if (ck?.mark === 'ok' && ck.solid) {
      r.s = '2x';
      r.n = pdfCheckedNote(today, r.d, r.p);
    }
    applied.push({ row: a.row.row, action: 'add', id: r.id, machine: r.m, after: r, fields: FIELDS.filter((k) => r[k]), why: a.row.f.why, by: a.row.f.by });
  }
  for (const x of applied) if (x.action === 'change') x.after = finalById.get(x.id);
  // Pairs demoted by compile() (their counterpart's value changed) are side effects too.
  for (const r of final) {
    const o = original.get(r.id);
    if (o && !used.has(r.id) && (o.s ?? '') !== (r.s ?? '')) touched.add(r.id);
  }
  applied.sort((a, b) => a.row - b.row);
  const data = { ...compiled, rows: final.map((r) => compiled.cols.map((c) => r[c] ?? '')) };
  return { next: data, problems, notes, applied, touched: [...touched] };
}

// ---------------------------------------------------------------------------
// Workbooks (data for write-excel-file; the caller writes the file)

export interface XCell {
  value?: string;
  type?: StringConstructor;
  format?: string;
  fontWeight?: 'bold';
  backgroundColor?: string;
  textColor?: string;
  wrap?: boolean;
}
export interface XSheet {
  sheet: string;
  data: (XCell | string | null)[][];
  columns: { width: number }[];
  stickyRowsCount?: number;
}

const HEAD_BG = '#E8F1EC';
/** Text cells, so Excel never turns "1-8" into a date or drops a "0" from "2.50". */
const txt = (v: string, extra: Partial<XCell> = {}): XCell => ({ value: v, type: String, format: '@', ...extra });

export const changeHeader = (): XCell[] => CHANGE_COLS.map((c) => txt(`${c.en} / ${c.ja}`, { fontWeight: 'bold', backgroundColor: HEAD_BG, wrap: true }));

/** Empty rows formatted as text, ready to type into. */
const blankRows = (n: number) => Array.from({ length: n }, () => CHANGE_COLS.map(() => txt('')));

export const EXAMPLE_ROWS: Rec[] = [
  { act: 'Change (example) / 変更（記入例）', id: 'R01234', m: 'XX-100', l: 'en', i: 'Machine weight', v: '4200', why: 'Example: weight corrected from the 2027 catalog p.12 / 記入例：2027年版カタログp.12で質量を修正', by: 'Sales (Tanaka)' },
  { act: 'Add (example) / 追加（記入例）', m: 'XX-100', l: 'ja', g: '能力、容量', i: '棒材作業能力', o: 'φ51 (OP)', v: '51', u: 'mm', d: '4800000JAA', p: '1-2', why: '記入例：新しい取説 4800000JAA の仕様表から / Example: from the new manual', by: '技術（佐藤）' },
  { act: 'Remove (example) / 削除（記入例）', id: 'R05678', m: 'XX-100', why: 'Example: row read twice by mistake / 記入例：同じ値が2回登録されていた', by: 'Engineering' },
];

export const INSTRUCTIONS: [string, string][] = [
  ['Change sheet for the Spec Search table', 'Spec Search 仕様表の変更シート'],
  ['', ''],
  ['Fill the "Changes" sheet: one row per change. Then upload this file on the Update data page of Spec Search.', '「Changes」シートに1行に1つの変更を書きます。書き終えたら Spec Search の「データ更新」ページでこのファイルをアップロードします。'],
  ['You see every change before anything is published, and every version can be rolled back.', '公開前にすべての変更を確認でき、どの版にも戻せます。'],
  ['', ''],
  ['Action: write Change, Add or Remove (変更・追加・削除).', '操作：「変更」「追加」「削除」（Change / Add / Remove）のどれかを書きます。'],
  ['Change: fix a value. Give the ID of the row (see "Download this machine\'s rows"), or leave ID empty and give Machine, Language, Item, Option and Document exactly as in the table. Fill only what changes; empty cells keep the current value. To empty a cell, write (blank).', '変更：値を直します。行のID（「この機種の行をダウンロード」で確認）を書くか、IDを空にして 機種・言語・項目・オプション・資料番号 を表のとおりに書きます。変える項目だけを書き、空のセルは今の値のままです。セルを空にしたいときは（空欄）と書きます。'],
  ['Add: a new value. Leave ID empty. Machine, Language, Item, Value, Document and Page are required. For a new manual, add one row per value of its spec table.', '追加：新しい値です。IDは空欄。機種・言語・項目・値・資料番号・ページは必須です。新しい取説は、仕様表の値ごとに1行ずつ追加します。'],
  ['Remove: delete a row. Give its ID, or Machine, Language, Item, Option and Document.', '削除：行を消します。IDか、機種・言語・項目・オプション・資料番号を書きます。'],
  ['', ''],
  ['Language: en for an English manual, ja for a Japanese manual. (In the document number, J at position 8 means Japanese.)', '言語：英語版の取説は en、日本語版は ja。（資料番号の8文字目が J なら日本語版です。）'],
  ['Value: copy it exactly as printed, with the inch figure in brackets if the manual has one. Unit goes in Unit only.', '値：印刷されたとおりに写します（インチ表記がある場合は括弧ごと）。単位は「単位」の列だけに書きます。'],
  ['Option: the column heading when the table has several value columns (for example φ51 (OP)). Otherwise leave it empty.', 'オプション：表に値の列が複数あるときの列見出し（例：φ51 (OP)）。それ以外は空欄。'],
  ['Page: the page number printed on the page (for example 1-2 or APP-3), not the PDF page number.', 'ページ：ページに印刷されている番号（例：1-2、付録-3）。PDFのページ番号ではありません。'],
  ['Reason / source and Requested by: who asked and where the new value comes from. They are kept with the version.', '理由・出典と依頼者：誰の依頼で、新しい値の出典は何か。版の記録に残ります。'],
  ['', ''],
  ['The rows on "Changes" marked (example) show how to fill it; they are skipped. You can delete them.', '「Changes」の（記入例）の行は書き方の例で、読み飛ばされます。消してもかまいません。'],
  ['The cells are formatted as text so Excel does not turn 1-2 into a date. Keep them that way.', 'セルは文字列の書式です（1-2 が日付にならないように）。書式は変えないでください。'],
  ['Never edit the master Excel by hand. Every change goes through a change sheet.', 'マスターのExcelは直接編集しないでください。変更はすべて変更シートで行います。'],
];

/** The change-sheet template: Changes (header, 3 examples, empty text rows) + Instructions. */
export function templateSheets(blank = 300): XSheet[] {
  const example = (r: Rec) => CHANGE_COLS.map((c) => txt(r[c.key] ?? '', { textColor: '#777777' }));
  return [
    { sheet: CHANGE_SHEET, data: [changeHeader(), ...EXAMPLE_ROWS.map(example), ...blankRows(blank)], columns: CHANGE_COLS.map((c) => ({ width: c.w })), stickyRowsCount: 1 },
    instructionsSheet(),
  ];
}

export function instructionsSheet(): XSheet {
  return {
    sheet: 'Instructions',
    data: [[txt('English', { fontWeight: 'bold', backgroundColor: HEAD_BG }), txt('日本語', { fontWeight: 'bold', backgroundColor: HEAD_BG })], ...INSTRUCTIONS.map(([en, ja]) => [txt(en, { wrap: true }), txt(ja, { wrap: true })])],
    columns: [{ width: 80 }, { width: 80 }],
  };
}

/** One machine's current rows in change-sheet form (Action empty): shows the exact naming and IDs. */
export function machineSheets(data: SpecData, machine: string, blank = 50): XSheet[] {
  const recs = ensureIds(toRecords(data)).filter((r) => r.m === machine);
  const row = (r: Rec) => CHANGE_COLS.map((c) => txt(c.key === 'act' || c.key === 'why' || c.key === 'by' ? '' : (r[c.key] ?? '')));
  return [{ sheet: CHANGE_SHEET, data: [changeHeader(), ...recs.map(row), ...blankRows(blank)], columns: CHANGE_COLS.map((c) => ({ width: c.w })), stickyRowsCount: 1 }, instructionsSheet()];
}

/** The machine names in the data, in table order. */
export const machinesOf = (data: SpecData) => [...new Set(toRecords(data).map((r) => r.m))];

/** "Spec table 2026-12-15 v12.xlsx" */
export const masterFileName = (date: string, v: number) => `Spec table ${date} v${v}.xlsx`;

