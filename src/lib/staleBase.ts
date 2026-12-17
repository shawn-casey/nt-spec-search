/**
 * Would a whole-table upload undo newer edits?
 *
 * A master workbook says which version it was made from (its "How to edit" stamp, see readStamp in
 * specSheet.ts). When that version is older than the live one, the versions published since then are
 * walked one by one to see which rows each changed. A row the upload puts back to how it was in the
 * file's version, although a later version changed it, is an edit the upload would undo.
 * Without a stamp the base is unknown: the rows the upload changes are flagged when a recent version
 * also changed them.
 */
import { CONTENT, ensureIds, toRecords, type Diff, type Rec, type SpecData } from './specSheet.ts';

/** The fields compared: a row's content and its conflict notes. */
const KEYS = [...CONTENT, 'c', 'cj'];

export interface VersionMeta {
  v: number;
  at: string;
  note: string;
  by?: string;
}

/** One version's change to one row. */
export interface RowEdit {
  v: number;
  at: string;
  by: string;
  note: string;
  before: Rec | null; // null: the version added the row
  after: Rec | null; // null: the version removed it
  fields: string[];
}

export type RowMap = Map<string, Rec>;
export type EditLog = Map<string, RowEdit[]>;

export const rowMap = (data: SpecData): RowMap => new Map(ensureIds(toRecords(data)).map((r) => [r.id, r]));

export function sameRow(a: Rec | null | undefined, b: Rec | null | undefined): boolean {
  if (!a || !b) return !a && !b;
  return KEYS.every((k) => (a[k] ?? '') === (b[k] ?? ''));
}

const fieldsOf = (a: Rec | null, b: Rec | null) => (a && b ? KEYS.filter((k) => (a[k] ?? '') !== (b[k] ?? '')) : KEYS.filter((k) => (a ?? b)?.[k]));

/** Add what one version changed (prev -> cur) to the log. */
export function logEdits(log: EditLog, prev: RowMap, cur: RowMap, meta: VersionMeta): void {
  const add = (id: string, before: Rec | null, after: Rec | null) => {
    const e: RowEdit = { v: meta.v, at: meta.at, by: meta.by ?? '', note: meta.note, before, after, fields: fieldsOf(before, after) };
    log.set(id, [...(log.get(id) ?? []), e]);
  };
  for (const [id, r] of cur) {
    const p = prev.get(id) ?? null;
    if (!sameRow(p, r)) add(id, p, r);
  }
  for (const [id, p] of prev) if (!cur.has(id)) add(id, p, null);
}

/** A row the upload would put back to how it was in the file's version. */
export interface Undo {
  id: string;
  base: Rec | null; // in the file's version (null: not there yet)
  live: Rec | null; // now (null: removed since)
  uploaded: Rec | null; // in the upload (null: left out)
  edits: RowEdit[]; // the later versions that changed it
}

/**
 * Rows changed by later versions (the log) that the upload puts back to their base state:
 * uploaded equals the base row (or both are missing) but differs from the live row.
 */
export function findUndos(base: RowMap, live: RowMap, log: EditLog, uploaded: Rec[]): Undo[] {
  const up = new Map(uploaded.filter((r) => r.id).map((r) => [r.id, r]));
  const out: Undo[] = [];
  for (const [id, edits] of log) {
    const b = base.get(id) ?? null;
    const l = live.get(id) ?? null;
    const u = up.get(id) ?? null;
    if (sameRow(b, l)) continue; // changed and changed back: nothing to undo
    if (sameRow(u, b) && !sameRow(u, l)) out.push({ id, base: b, live: l, uploaded: u, edits });
  }
  return out;
}

/** A row the upload changes that a recent version also changed (when the file's base version is unknown). */
export interface Recent {
  id: string;
  live: Rec | null;
  uploaded: Rec | null;
  edits: RowEdit[];
}

/**
 * The upload's changes compared with live (d), limited to rows the log says were edited recently.
 * Added rows count only when their ID came from the file (`fileIds`): IDs given to new rows may repeat one
 * that a recent version added and removed.
 */
export function findRecent(d: Diff, log: EditLog, live: RowMap, fileIds: Set<string>): Recent[] {
  const out: Recent[] = [];
  const seen = new Set<string>();
  const push = (id: string, uploaded: Rec | null) => {
    const edits = log.get(id);
    if (!edits || seen.has(id)) return;
    seen.add(id);
    out.push({ id, live: live.get(id) ?? null, uploaded, edits });
  };
  for (const c of d.changed) if (KEYS.some((k) => (c.before[k] ?? '') !== (c.after[k] ?? ''))) push(c.after.id, c.after);
  for (const r of d.removed) push(r.id, null);
  for (const r of d.added) if (r.id && fileIds.has(r.id)) push(r.id, r);
  return out;
}

/**
 * Walk the versions from `from` to the live one and log which rows each changed.
 * `load(v)` fetches a stored version (null when it is not kept); the live version's data is `live`.
 * Returns null when the starting version is not kept.
 */
export async function walkVersions(
  from: number,
  metas: VersionMeta[],
  live: SpecData,
  load: (v: number) => Promise<SpecData | null>,
  progress: (v: number) => void = () => {},
): Promise<{ base: RowMap; log: EditLog } | null> {
  const liveV = metas[0]?.v ?? 0;
  const first = await load(from);
  if (!first) return null;
  const base = rowMap(first);
  const log: EditLog = new Map();
  let prev = base;
  for (let v = from + 1; v <= liveV; v++) {
    const meta = metas.find((m) => m.v === v);
    if (!meta) continue;
    progress(v);
    const data = v === liveV ? live : await load(v);
    if (!data) continue;
    const cur = rowMap(data);
    logEdits(log, prev, cur, meta);
    prev = cur;
  }
  return { base, log };
}
