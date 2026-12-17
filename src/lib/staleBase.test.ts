// Stale-base detection for whole-table uploads. Made-up data only.
import { describe, expect, it } from 'vitest';
import { diff, toRecords, type Rec, type SpecData } from './specSheet';
import { findRecent, findUndos, rowMap, walkVersions, type VersionMeta } from './staleBase';

const COLS = ['id', 'm', 'e', 'l', 'g', 'i', 'o', 'v', 'u', 'r', 'd', 'p', 's'];
const r = (id: string, i: string, v: string): Rec => ({ id, m: 'XX-100', e: '', l: 'en', g: 'General', i, o: '', v, u: 'mm', r: '', d: '4800000EAA', p: '1-1', s: 'ej' });
const data = (rows: Rec[]): SpecData => ({ cols: COLS, rows: rows.map((x) => COLS.map((c) => x[c] ?? '')) });

// v1: the master the file was made from. v2 changes R1 (Shawn), v3 adds R5, v4 removes R3,
// v5 changes R4 and v6 changes it back.
const v1 = [r('R1', 'Bar size', '50'), r('R2', 'Swing', '190'), r('R3', 'Weight', '1234'), r('R4', 'Stroke', '100')];
const v2 = [r('R1', 'Bar size', '65'), ...v1.slice(1)];
const v3 = [...v2, r('R5', 'Tank capacity', '115')];
const v4 = v3.filter((x) => x.id !== 'R3');
const v5 = v4.map((x) => (x.id === 'R4' ? { ...x, v: '120' } : x));
const v6 = v4;
const stored = new Map([v1, v2, v3, v4, v5, v6].map((rows, i) => [i + 1, data(rows)]));
const metas: VersionMeta[] = [6, 5, 4, 3, 2, 1].map((v) => ({ v, at: `2026-12-1${v}T09:00:00Z`, note: `note ${v}`, by: v === 2 ? 'Shawn' : 'Tanaka' }));
const live = stored.get(6)!;
const load = async (v: number) => stored.get(v) ?? null;

describe('stale-base detection', () => {
  it('logs which rows each later version changed', async () => {
    const w = (await walkVersions(1, metas, live, load))!;
    expect([...w.log.keys()].sort()).toEqual(['R1', 'R3', 'R4', 'R5']);
    expect(w.log.get('R1')).toMatchObject([{ v: 2, by: 'Shawn', note: 'note 2', fields: ['v'] }]);
    expect(w.log.get('R5')![0]).toMatchObject({ v: 3, before: null });
    expect(w.log.get('R3')![0]).toMatchObject({ v: 4, after: null });
    expect(w.log.get('R4')!.map((e) => e.v)).toEqual([5, 6]);
  });

  it('flags an upload made from v1 that would undo later changes', async () => {
    const w = (await walkVersions(1, metas, live, load))!;
    // the old master with one change of its own (R2)
    const upload = v1.map((x) => (x.id === 'R2' ? { ...x, v: '200' } : { ...x }));
    const undos = findUndos(w.base, rowMap(live), w.log, upload);
    expect(undos.map((u) => u.id).sort()).toEqual(['R1', 'R3', 'R5']);
    const r1 = undos.find((u) => u.id === 'R1')!;
    expect([r1.base!.v, r1.live!.v, r1.uploaded!.v]).toEqual(['50', '65', '50']);
    expect(undos.find((u) => u.id === 'R5')!.uploaded).toBeNull(); // left out: it would be removed
    expect(undos.find((u) => u.id === 'R3')!.live).toBeNull(); // removed since: it would come back
  });

  it('does not flag rows that keep the later change, rows changed and changed back, or the upload’s own edits', async () => {
    const w = (await walkVersions(1, metas, live, load))!;
    const upload = toRecords(live).map((x) => (x.id === 'R2' ? { ...x, v: '200' } : x));
    expect(findUndos(w.base, rowMap(live), w.log, upload)).toEqual([]);
  });

  it('only the versions after the file’s version count', async () => {
    const w = (await walkVersions(3, metas, live, load))!;
    const undos = findUndos(w.base, rowMap(live), w.log, v3);
    expect(undos.map((u) => u.id)).toEqual(['R3']); // v4 removed it; R1 was already 65 in v3
  });

  it('gives null when the file’s version is not kept', async () => {
    expect(await walkVersions(0, metas, live, load)).toBeNull();
  });

  it('without a stamp, flags the changed rows that recent versions also changed', async () => {
    const w = (await walkVersions(1, metas, live, load))!;
    const upload = toRecords(live).map((x) => (x.id === 'R1' ? { ...x, v: '70' } : x.id === 'R2' ? { ...x, v: '200' } : x));
    upload.push(r('R6', 'New item', '1'));
    upload.push(r('R3', 'Weight', '1234')); // a removed row back with its old ID
    const d = diff(toRecords(live), upload);
    const recent = findRecent(d, w.log, rowMap(live), new Set(['R1', 'R2', 'R4', 'R5', 'R3']));
    expect(recent.map((x) => x.id).sort()).toEqual(['R1', 'R3']);
    // a new row whose ID was given by the site is not flagged even if a recent version used that ID
    expect(findRecent(diff(toRecords(live), [...toRecords(live), r('R3', 'Other', '9')]), w.log, rowMap(live), new Set())).toEqual([]);
  });
});
