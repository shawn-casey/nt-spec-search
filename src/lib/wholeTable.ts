/**
 * "Replace the whole table": a complete master workbook uploaded on the Update data page, most often
 * the file the company's Claude returns after it was given the current master and a new manual.
 *
 * The file's own Check status, Last edited and Check note columns are never trusted: the site decides them.
 * - A row that is new, or whose content changed compared with the live table (any of machine, edition,
 *   language, group, item, option, value, unit, remarks, document, page), becomes "ed" with today's date.
 *   If it solidly passed the PDF check (pdfCheck.ts) it becomes "2x" with the check note instead, as in
 *   change sheets.
 * - A row whose only change is its Check status keeps its live status; the change is listed as ignored.
 *   The one exception is a conflict: status "cf" is taken when the file also gives a conflict note.
 * - Rows that did not change keep their live status, date and check note.
 * - The counterpart (Pair ID) of a changed row loses "same in both manuals" (ej / tx -> 2x).
 * - A new row from the General Catalog, the Options Guide or a web page (status "cat", written by
 *   scripts/make-config-rows.mjs) keeps "cat": it says the value is not from a manual, so it can never
 *   pass for a checked manual value.
 */
import type { RowCheckResult } from './changeSheet.ts';
import { noPdfDoc } from './pdfCheck.ts';
import { CONTENT, diff, ensureIds, idNum, idOf, otherText, pdfCheckedNote, SHEET_COLS, toRecords, type Diff, type Rec, type SpecData } from './specSheet.ts';

export interface IgnoredStatus {
  id: string;
  rec: Rec; // the row as published
  from: string; // live status (kept)
  to: string; // what the file said
}

export interface WholeResult {
  next: SpecData;
  d: Diff; // compared with the live table, with the statuses the site set
  /** New and changed rows (as published), for the PDF check. */
  checkRows: Rec[];
  /** Changed or new rows whose file status was replaced, by ID: the status the file gave. */
  overridden: Map<string, string>;
  /** Rows whose only change was the Check status: not taken. */
  ignored: IgnoredStatus[];
  /** Rows that became "cf" (the file set it, with a note). */
  conflicts: string[];
  /** Rows whose conflict note (EN or JA) changed. */
  notes: string[];
  /** Rows whose "same in both manuals" was dropped because their counterpart changed. */
  touched: string[];
}

const changedContent = (a: Rec, b: Rec) => CONTENT.some((k) => (a[k] ?? '') !== (b[k] ?? ''));

/**
 * Apply a complete uploaded table to the live data. `checks` (by row ID, as published) are the PDF
 * checks of new and changed rows: run compileWhole once without them to get `checkRows` and their IDs,
 * check those rows, then run it again with the results (the IDs come out the same).
 */
export function compileWhole(live: SpecData, recs: Rec[], opts: { today: string; checks?: Map<string, RowCheckResult> }): WholeResult {
  const { today } = opts;
  const before = ensureIds(toRecords(live));
  const old = new Map(before.map((r) => [r.id, r]));
  let next = Math.max(0, ...before.map((r) => idNum(r.id)), ...recs.map((r) => idNum(r.id ?? ''))) + 1;
  const out = recs.map((r) => ({ ...r }));
  for (const r of out) if (!r.id) r.id = idOf(next++);
  const byId = new Map(out.map((r) => [r.id, r]));

  const changed = new Set<string>();
  const checkRows: Rec[] = [];
  const overridden = new Map<string, string>();
  const ignored: IgnoredStatus[] = [];
  const conflicts: string[] = [];
  const notes: string[] = [];

  for (const r of out) {
    const b = old.get(r.id);
    const fileS = r.s ?? '';
    if (!b || changedContent(b, r)) {
      const ck = opts.checks?.get(r.id);
      if (ck?.mark === 'ok' && ck.solid) {
        r.s = '2x';
        r.n = pdfCheckedNote(today, r.d, r.p);
      } else if (fileS === 'cat' && noPdfDoc(r.d) && (!b || b.s === 'cat')) {
        r.s = 'cat';
        r.n = '';
      } else {
        r.s = 'ed';
        r.n = '';
      }
      r.upd = today;
      if (!b) r.xs = ''; // never taken from the file for a new row
      else r.xs = b.xs ?? '';
      if (fileS && fileS !== r.s && fileS !== (b?.s ?? '')) overridden.set(r.id, fileS);
      changed.add(r.id);
      checkRows.push(r);
      if (b && ((b.c ?? '') !== (r.c ?? '') || (b.cj ?? '') !== (r.cj ?? ''))) notes.push(r.id);
      continue;
    }
    // Same content as the live row.
    const noteChanged = (b.c ?? '') !== (r.c ?? '') || (b.cj ?? '') !== (r.cj ?? '');
    if (noteChanged) notes.push(r.id);
    const liveS = b.s ?? '';
    if (fileS !== liveS && fileS === 'cf' && (!!(r.c ?? '').trim() || !!(r.cj ?? '').trim())) {
      r.s = 'cf';
      r.upd = today;
      r.n = b.n ?? '';
      conflicts.push(r.id);
    } else {
      if (fileS !== liveS) ignored.push({ id: r.id, rec: r, from: liveS, to: fileS });
      r.s = liveS;
      r.upd = noteChanged ? today : (b.upd ?? '');
      r.n = b.n ?? '';
    }
    r.xs = b.xs ?? '';
    // A row moved to another counterpart is no longer "same in both manuals" until checked again.
    if ((b.pair ?? '') !== (r.pair ?? '') && (r.s === 'ej' || r.s === 'tx')) r.s = '2x';
  }

  // The counterpart of a changed row is no longer "same in both manuals".
  const touched: string[] = [];
  for (const id of changed) {
    const r = byId.get(id)!;
    const p = r.pair ? byId.get(r.pair) : undefined;
    if (p && !changed.has(p.id) && (p.s === 'ej' || p.s === 'tx')) {
      p.s = '2x';
      touched.push(p.id);
    }
  }

  // "Other manual" text: rebuilt from the Pair ID; rows without one keep the live text (new rows get none).
  for (const r of out) {
    const p = r.pair ? byId.get(r.pair) : undefined;
    const b = old.get(r.id);
    r.x = p ? otherText(p) : r.pair ? '' : (b?.x ?? '');
  }

  const cols = SHEET_COLS.map((c) => c.key);
  const data: SpecData = { ...live, cols, rows: out.map((r) => cols.map((c) => r[c] ?? '')) };
  return { next: data, d: diff(before, out), checkRows, overridden, ignored, conflicts, notes, touched };
}
