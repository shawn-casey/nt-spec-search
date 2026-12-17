// Whole-table uploads: the site decides the check status. Made-up data only.
import { describe, expect, it } from 'vitest';
import type { RowCheckResult } from './changeSheet';
import { checkRow, type PdfDoc } from './pdfCheck';
import { parseSheet, readStamp, sheetRows, stampLine, toRecords, type Rec, type SpecData } from './specSheet';
import { compileWhole } from './wholeTable';

const COLS = ['id', 'm', 'e', 'l', 'g', 'i', 'o', 'v', 'u', 'r', 'd', 'p', 's', 'pair', 'x', 'c', 'cj', 'xs', 'upd', 'n'];
const row = (o: Rec) => COLS.map((c) => o[c] ?? '');
const live: SpecData = {
  cols: COLS,
  rows: [
    row({ id: 'R00001', m: 'XX-100', l: 'en', g: 'Capacity', i: 'Max. bar size', v: '50', u: 'mm', d: '4800000EAA', p: '1-1', s: 'ej', pair: 'R00002' }),
    row({ id: 'R00002', m: 'XX-100', l: 'ja', g: '能力', i: '棒材作業能力', v: '50', u: 'mm', d: '4800000JAA', p: '1-1', s: 'ej', pair: 'R00001' }),
    row({ id: 'R00003', m: 'XX-100', l: 'en', g: 'General', i: 'Machine weight', v: '1234', u: 'kg', d: '4800000EAA', p: '1-8', s: '2x' }),
    row({ id: 'R00004', m: 'XX-100', l: 'en', g: 'General', i: 'Floor space', v: '1000×1000', u: 'mm', d: '4800000EAA', p: '1-8', s: 'ed', upd: '2026-12-01' }),
    row({ id: 'R00005', m: 'XX-100', l: 'en', g: 'Machine configuration', i: 'Tailstock', v: 'None', d: 'E0701', p: '12', s: 'cat' }),
  ],
};
const TODAY = '2026-12-17';
/** The live rows as an uploaded file would give them back. */
const file = (): Rec[] => toRecords(live).map((r) => ({ ...r }));
const byId = (recs: Rec[]) => new Map(recs.map((r) => [r.id, r]));
const out = (recs: Rec[], checks?: Map<string, RowCheckResult>) => {
  const w = compileWhole(live, recs, { today: TODAY, checks });
  return { w, rows: byId(toRecords(w.next)) };
};

describe('whole-table upload: check status', () => {
  it('an unchanged file changes nothing', () => {
    const { w } = out(file());
    expect(w.d).toEqual({ added: [], removed: [], changed: [] });
    expect(w.ignored).toEqual([]);
    expect(w.checkRows).toEqual([]);
  });

  it('ignores the status of a changed row: "eye" in the file becomes "ed", and its pair loses ej', () => {
    const f = file();
    f[0].v = '51';
    f[0].s = 'eye';
    f[0].n = 'Checked by eye';
    const { w, rows } = out(f);
    expect(rows.get('R00001')).toMatchObject({ v: '51', s: 'ed', upd: TODAY, n: '' });
    expect(rows.get('R00002')!.s).toBe('2x');
    expect(rows.get('R00002')!.x).toBe('Max. bar size = 51 (4800000EAA p.1-1)');
    expect(w.overridden.get('R00001')).toBe('eye');
    expect(w.touched).toEqual(['R00002']);
    expect(w.checkRows.map((r) => r.id)).toEqual(['R00001']);
  });

  it('ignores the status of new rows, with or without an ID', () => {
    const f = file();
    f.push({ id: 'R90001', m: 'XX-100', l: 'en', g: 'Capacity', i: 'Spindle speed', v: '6000', u: 'min-1', d: '4800000EAA', p: '1-2', s: '2x', n: 'Checked against the PDF', upd: '2020-01-01', xs: 'faked' });
    f.push({ id: '', m: 'XX-100', l: 'en', g: 'Capacity', i: 'Tool stations', v: '12', d: '4800000EAA', p: '1-2', s: 'tx', x: 'faked other manual' });
    const { w, rows } = out(f);
    expect(rows.get('R90001')).toMatchObject({ s: 'ed', upd: TODAY, n: '', xs: '' });
    const fresh = w.d.added.find((r) => r.i === 'Tool stations')!;
    expect(fresh.id).toBe('R90002');
    expect(rows.get('R90002')).toMatchObject({ s: 'ed', upd: TODAY, x: '' });
    expect(w.d.added).toHaveLength(2);
  });

  it('does not take a change of the check status alone, and lists it', () => {
    const f = file();
    f[2].s = 'ej'; // 2x -> ej
    f[3].s = 'eye'; // ed -> eye
    f[3].upd = '';
    f[3].n = 'Checked by eye on the page';
    const { w, rows } = out(f);
    expect(rows.get('R00003')!.s).toBe('2x');
    expect(rows.get('R00004')).toMatchObject({ s: 'ed', upd: '2026-12-01', n: '' });
    expect(w.ignored.map((x) => [x.id, x.from, x.to])).toEqual([
      ['R00003', '2x', 'ej'],
      ['R00004', 'ed', 'eye'],
    ]);
    expect(w.d.changed).toEqual([]);
  });

  it('takes a conflict (cf) only with a conflict note', () => {
    const f = file();
    f[2].s = 'cf';
    f[2].c = 'The Japanese manual says 1243 kg.';
    f[3].s = 'cf'; // no note
    const { w, rows } = out(f);
    expect(rows.get('R00003')).toMatchObject({ s: 'cf', c: 'The Japanese manual says 1243 kg.', upd: TODAY });
    expect(rows.get('R00004')!.s).toBe('ed');
    expect(w.conflicts).toEqual(['R00003']);
    expect(w.notes).toEqual(['R00003']);
    expect(w.ignored.map((x) => x.id)).toEqual(['R00004']);
    expect(w.d.changed.map((c) => [c.after.id, c.fields])).toEqual([['R00003', ['s', 'c']]]);
  });

  it('keeps a conflict-note edit on an unchanged row, with the live status', () => {
    const f = file();
    f[0].cj = '英語版と同じ';
    const { w, rows } = out(f);
    expect(rows.get('R00001')).toMatchObject({ s: 'ej', cj: '英語版と同じ' });
    expect(w.notes).toEqual(['R00001']);
  });

  it('gives "2x" only to a new or changed row that solidly passed the PDF check', () => {
    const f = file();
    f[2].v = '1250';
    f[2].s = '2x';
    f.push({ m: 'XX-100', l: 'en', g: 'General', i: 'Tank capacity', v: '115', u: 'L', d: '4800000EAA', p: '1-8', s: '2x' });
    const first = compileWhole(live, f, { today: TODAY });
    expect(first.checkRows.map((r) => r.s)).toEqual(['ed', 'ed']); // no PDF: edited
    const ids = first.checkRows.map((r) => r.id);
    const solid = new Map<string, RowCheckResult>(ids.map((id) => [id, { mark: 'ok', solid: true }]));
    const { rows } = out(f, solid);
    for (const id of ids) expect(rows.get(id)).toMatchObject({ s: '2x', upd: TODAY, n: `Checked against the PDF (4800000EAA p.1-8) on ${TODAY} / ${TODAY} PDF（4800000EAA p.1-8）と照合` });
    // found but not solid, or not found: edited
    const loose = new Map<string, RowCheckResult>([
      [ids[0], { mark: 'ok', solid: false }],
      [ids[1], { mark: 'warn', solid: false }],
    ]);
    expect(ids.map((id) => out(f, loose).rows.get(id)!.s)).toEqual(['ed', 'ed']);
  });

  it('runs the real PDF check on changed rows', () => {
    const pdf: PdfDoc = { file: '4800000EAA.pdf', doc: '4800000EAA', pages: [{ n: 1, label: '', items: ['1-8', '\n', 'Machine weight', ' ', 'kg', ' ', '1,250', '\n'] }] };
    const f = file();
    f[2].v = '1250';
    const first = compileWhole(live, f, { today: TODAY });
    const checks = new Map(first.checkRows.map((r) => [r.id, checkRow(r as never, pdf)]));
    expect(checks.get('R00003')).toMatchObject({ mark: 'ok', solid: true });
    expect(out(f, checks).rows.get('R00003')!.s).toBe('2x');
    f[2].v = '1260';
    const wrong = new Map([['R00003', checkRow({ ...f[2] } as never, pdf)]]);
    expect(wrong.get('R00003')!.mark).toBe('warn');
    expect(out(f, wrong).rows.get('R00003')!.s).toBe('ed');
  });

  it('keeps "cat" only for a row from the catalog, Options Guide or a web page', () => {
    const f = file();
    f.push({ m: 'XX-100', l: 'en', g: 'Machine configuration', i: 'Y axis', v: 'Standard', d: 'E0701', p: '12', s: 'cat' });
    f.push({ m: 'XX-100', l: 'en', g: 'Capacity', i: 'Chuck size', v: '6', u: 'in', d: '4800000EAA', p: '1-1', s: 'cat' });
    const { w } = out(f);
    expect(w.d.added.map((r) => r.s)).toEqual(['cat', 'ed']);
  });

  it('removes rows left out of the file', () => {
    const { w } = out(file().slice(0, 4));
    expect(w.d.removed.map((r) => r.id)).toEqual(['R00005']);
  });
});

describe('the version stamp of a master workbook', () => {
  const how = (stamp: string) => [['The master spec table'], [stamp], [''], ['…']];
  it('reads it back from "How to edit" or 更新方法', () => {
    expect(readStamp([{ sheet: 'Specs', data: [] }, { sheet: 'How to edit', data: how(stampLine(4, '2026-12-17', 'Shawn', 'Rollback to version 2', 'en')) }])).toBe(4);
    expect(readStamp([{ sheet: '更新方法', data: how(stampLine(12, '2026-12-17', '佐藤', '', 'ja')) }])).toBe(12);
    expect(stampLine(4, '2026-12-17', 'Shawn', 'Rollback to version 2', 'en')).toBe('Version 4 · 2026-12-17 · updated by Shawn · Rollback to version 2');
  });
  it('finds it in a renamed sheet, and gives null without one', () => {
    expect(readStamp([{ sheet: 'Specs', data: [['Version 9 of the specs']] }, { sheet: 'Sheet2', data: how('Version 7 · 2026-12-17') }])).toBe(7);
    expect(readStamp([{ sheet: 'Specs', data: [] }])).toBeNull();
    expect(readStamp([{ sheet: 'How to edit', data: how('Version: unknown (made from the local copy)') }])).toBeNull();
    expect(readStamp([{ sheet: 'How to edit', data: how('Options Guide Version 4.0') }])).toBeNull();
  });
  it('a downloaded master parses back as the live table', () => {
    const { recs, problems } = parseSheet(sheetRows(live, 'ja'));
    expect(problems).toEqual([]);
    expect(compileWhole(live, recs, { today: TODAY }).d).toEqual({ added: [], removed: [], changed: [] });
  });
});
