import { describe, expect, it } from 'vitest';
import { applyChanges, CHANGE_COLS, machineSheets, parseChangeSheet, templateSheets, type RowCheckResult } from './changeSheet';
import { toRecords, type SpecData } from './specSheet';

// Made-up machines and figures only.
const cols = ['id', 'm', 'e', 'l', 'g', 'i', 'o', 'v', 'u', 'r', 'd', 'p', 's', 'pair', 'x', 'c', 'cj', 'xs', 'upd', 'n'];
const row = (o: Record<string, string>) => cols.map((c) => o[c] ?? '');
const base: SpecData = {
  cols,
  rows: [
    row({ id: 'R00001', m: 'XX-100', l: 'en', g: 'Capacity', i: 'Max. bar size', v: '50 [1.97]', u: 'mm [in]', d: '4800000EAA', p: '1-1', s: 'ej', pair: 'R00002' }),
    row({ id: 'R00002', m: 'XX-100', l: 'ja', g: '能力', i: '棒材作業能力', v: '50', u: 'mm', d: '4800000JAA', p: '1-1', s: 'ej', pair: 'R00001' }),
    row({ id: 'R00003', m: 'XX-100', l: 'en', g: 'General', i: 'Machine weight', v: '1234', u: 'kg', d: '4800000EAA', p: '1-8', s: '2x' }),
    row({ id: 'R00004', m: 'XX-100', l: 'en', g: 'L-spindle', i: 'Spindle speed', o: 'φ42', v: '45 to 6000', u: 'min-1', d: '4800000EAA', p: '1-2', s: '2x' }),
    row({ id: 'R00005', m: 'XX-100', l: 'en', g: 'R-spindle', i: 'Spindle speed', o: 'φ42', v: '45 to 5000', u: 'min-1', d: '4800000EAA', p: '1-4', s: '2x' }),
    row({ id: 'R00006', m: 'YY-200', l: 'en', g: 'General', i: 'Machine weight', v: '2222', u: 'kg', d: '4800001EAA', p: '1-8', s: '2x' }),
  ],
  site: {},
};

const HEAD = CHANGE_COLS.map((c) => `${c.en} / ${c.ja}`);
const sheet = (...lines: Record<string, unknown>[]): unknown[][] => [HEAD, ...lines.map((o) => CHANGE_COLS.map((c) => o[c.key] ?? null))];
const apply = (table: unknown[][], checks?: Map<number, RowCheckResult>) => {
  const p = parseChangeSheet(table);
  expect(p.problems).toEqual([]);
  return applyChanges(base, p.rows, { today: '2026-12-15', checks });
};
const recsOf = (d: SpecData | null) => toRecords(d!);

describe('change sheet: reading', () => {
  it('reads English, Japanese and two-language headers, and Japanese actions', () => {
    for (const head of [CHANGE_COLS.map((c) => c.en), CHANGE_COLS.map((c) => c.ja), HEAD]) {
      const p = parseChangeSheet([head, CHANGE_COLS.map((c) => (c.key === 'act' ? '変更' : c.key === 'id' ? 'R00003' : c.key === 'v' ? '1300' : null))]);
      expect(p.problems).toEqual([]);
      expect(p.rows[0]).toMatchObject({ row: 2, action: 'change' });
      expect(p.rows[0].f.v).toBe('1300');
    }
  });

  it('finds the header below a title row and reports real Excel row numbers', () => {
    const p = parseChangeSheet([['My changes'], HEAD, [], CHANGE_COLS.map((c) => (c.key === 'act' ? 'Frobnicate' : null))]);
    expect(p.problems.map((x) => x.row)).toEqual([4]);
  });

  it('skips example rows and blank lines', () => {
    const p = parseChangeSheet(sheet({ act: 'Add (example) / 追加（記入例）', m: 'XX-100' }, {}, { act: 'Remove', id: 'R00003' }));
    expect(p.rows).toHaveLength(1);
    expect(p.notes[0].message).toMatch(/1 example/);
  });

  it('refuses Excel dates in Page or Value', () => {
    const p = parseChangeSheet(sheet({ act: 'Add', m: 'XX-100', l: 'en', i: 'X', v: new Date('2026-01-08'), d: '4800000EAA', p: new Date('2026-01-08') }));
    expect(p.problems.map((x) => x.row)).toEqual([2, 2]);
    expect(p.problems[0].message).toMatch(/date.*日付/);
  });

  it('needs the key columns', () => {
    expect(parseChangeSheet([['Action', 'Item'], ['Add', 'x']]).problems.length).toBeGreaterThan(0);
    expect(parseChangeSheet([['foo'], ['bar']]).problems[0].row).toBe(1);
  });
});

describe('change sheet: applying', () => {
  it('changes a value by ID: marked edited, its pair loses "same in both"', () => {
    const r = apply(sheet({ act: 'Change', id: 'R00001', v: '51 [2.01]', why: 'catalog', by: 'Sales' }));
    expect(r.problems).toEqual([]);
    const out = recsOf(r.next);
    expect(out[0]).toMatchObject({ v: '51 [2.01]', s: 'ed', upd: '2026-12-15' });
    expect(out[1].s).toBe('2x');
    expect(out[1].x).toBe('Max. bar size = 51 [2.01] (4800000EAA p.1-1)');
    expect(r.applied[0]).toMatchObject({ action: 'change', id: 'R00001', fields: ['v'], why: 'catalog', by: 'Sales' });
    expect(r.applied[0].before!.v).toBe('50 [1.97]');
    expect(r.touched).toEqual(['R00002']);
  });

  it('changes a value found by Machine + Language + Item + Option + Document, ignoring spaces and case', () => {
    const r = apply(sheet({ act: 'Change', m: 'xx-100', l: 'EN', i: 'Machine  weight', d: '4800000EAA', v: '1300' }));
    expect(r.problems).toEqual([]);
    expect(recsOf(r.next)[2]).toMatchObject({ id: 'R00003', v: '1300', s: 'ed' });
  });

  it('refuses a key that matches several rows, unless Group or Page tells them apart', () => {
    const p = parseChangeSheet(sheet({ act: 'Change', m: 'XX-100', l: 'en', i: 'Spindle speed', o: 'φ42', d: '4800000EAA', v: '45 to 6500' }));
    const bad = applyChanges(base, p.rows);
    expect(bad.next).toBeNull();
    expect(bad.problems[0]).toMatchObject({ row: 2 });
    expect(bad.problems[0].message).toMatch(/2 rows match.*R00004, R00005.*IDで指定/);
    const ok = apply(sheet({ act: 'Change', m: 'XX-100', l: 'en', g: 'R-spindle', i: 'Spindle speed', o: 'φ42', d: '4800000EAA', v: '45 to 5500' }));
    expect(recsOf(ok.next)[4].v).toBe('45 to 5500');
  });

  it('reports a row that does not exist, a wrong ID and a clash, with row numbers', () => {
    const p = parseChangeSheet(
      sheet(
        { act: 'Change', m: 'XX-100', l: 'en', i: 'Nonexistent', d: '4800000EAA', v: '1' },
        { act: 'Change', id: 'R09999', v: '1' },
        { act: 'Change', id: 'R00006', m: 'XX-100', v: '1' },
        { act: 'Change', id: 'R00003', v: '1' },
        { act: 'Remove', id: 'R00003' },
      ),
    );
    const r = applyChanges(base, p.rows);
    expect(r.next).toBeNull();
    expect(r.problems.map((x) => x.row)).toEqual([2, 3, 4, 6]);
  });

  it('adds new rows after the same machine and document, as edited, with fresh IDs', () => {
    const r = apply(
      sheet(
        { act: 'Add', m: 'XX-100', l: 'en', g: 'General', i: 'Floor space', v: '2000×1500', u: 'mm', d: '4800000EAA', p: '1-8' },
        { act: '追加', m: 'XX-100', l: 'en', g: 'General', i: 'Machine height', v: '1800', u: 'mm', d: '4800000EAA', p: '1-8' },
      ),
    );
    const out = recsOf(r.next);
    expect(out.map((x) => x.id)).toEqual(['R00001', 'R00002', 'R00003', 'R00004', 'R00005', 'R00007', 'R00008', 'R00006']);
    expect(out[5]).toMatchObject({ i: 'Floor space', s: 'ed', upd: '2026-12-15' });
    expect(r.applied.map((a) => a.action)).toEqual(['add', 'add']);
  });

  it('writes new text the way the table does: normal-width symbols, no gaps next to Japanese', () => {
    const r = apply(sheet({ act: 'Add', m: 'XX-100', l: 'ja', g: '主軸', i: 'C 軸早送り速度', v: '0 ～ 0.006 未満', u: 'min－1', r: 'ISO230/1 による', d: '4800000JAA', p: '付録－1' }));
    expect(recsOf(r.next).find((x) => x.l === 'ja' && x.g === '主軸')).toMatchObject({ i: 'C軸早送り速度', v: '0 ~ 0.006未満', u: 'min-1', r: 'ISO230/1による', p: '付録-1' });
  });

  it('adds a whole new machine at the end', () => {
    const lines = Array.from({ length: 5 }, (_, i) => ({ act: 'Add', m: 'ZZ-300', l: 'ja', g: '能力', i: `項目${i}`, v: String(100 + i), u: 'mm', d: '4800002JAA', p: '1-2' }));
    const r = apply(sheet(...lines));
    const out = recsOf(r.next);
    expect(out.slice(-5).map((x) => x.m)).toEqual(Array(5).fill('ZZ-300'));
    expect(out).toHaveLength(11);
  });

  it('checks Add rows: required fields, empty ID, language against the document, duplicates', () => {
    const p = parseChangeSheet(
      sheet(
        { act: 'Add', m: 'XX-100', l: 'en', i: 'Floor space', v: '2000', d: '4800000EAA' },
        { act: 'Add', id: 'R00003', m: 'XX-100', l: 'en', i: 'X', v: '1', d: '4800000EAA', p: '1-8' },
        { act: 'Add', m: 'XX-100', l: 'en', i: 'X', v: '1', d: '4800000JAA', p: '1-8' },
        { act: 'Add', m: 'XX-100', l: 'en', g: 'General', i: 'Machine weight', v: '1234', u: 'kg', d: '4800000EAA', p: '1-8' },
      ),
    );
    const r = applyChanges(base, p.rows);
    expect(r.problems.map((x) => x.row)).toEqual([2, 3, 4, 5]);
    expect(r.problems[0].message).toMatch(/Page.*ページ/);
  });

  it('removes a row; its pair loses the link', () => {
    const r = apply(sheet({ act: '削除', id: 'R00002', why: 'duplicate' }));
    const out = recsOf(r.next);
    expect(out.map((x) => x.id)).not.toContain('R00002');
    expect(out[0]).toMatchObject({ id: 'R00001', pair: '', x: '', s: '2x' });
    expect(r.applied[0]).toMatchObject({ action: 'remove', id: 'R00002' });
  });

  it('clears a field with (blank) / （空欄）, never a required one', () => {
    const b2: SpecData = { ...base, rows: base.rows.map((r, i) => (i === 2 ? r.map((v, j) => (cols[j] === 'r' ? 'note' : v)) : r)) };
    const p = parseChangeSheet(sheet({ act: 'Change', id: 'R00003', r: '（空欄）' }, { act: 'Change', id: 'R00004', v: '(blank)' }));
    const r = applyChanges(b2, p.rows);
    expect(r.problems.map((x) => x.row)).toEqual([3]);
    const ok = applyChanges(b2, p.rows.slice(0, 1), { today: '2026-12-15' });
    expect(recsOf(ok.next)[2]).toMatchObject({ r: '', s: 'ed' });
  });

  it('skips unchanged rows without an Action, and refuses changed ones', () => {
    const p = parseChangeSheet(sheet({ id: 'R00003', m: 'XX-100', l: 'en', i: 'Machine weight', v: '1234' }, { id: 'R00004', m: 'XX-100', v: '999' }));
    const r = applyChanges(base, p.rows);
    expect(r.problems.map((x) => x.row)).toEqual([3]);
    expect(r.problems[0].message).toMatch(/Action is empty/);
  });

  it('refuses rows the AI marked CHECK until someone has looked', () => {
    const p = parseChangeSheet(sheet({ act: 'Add', m: 'XX-100', l: 'en', i: 'Height', v: '1800', r: 'CHECK 1)', d: '4800000EAA', p: '1-8' }, { act: 'Add', m: 'XX-100', l: 'en', i: 'Height check', v: '1', r: 'Checked by ISO', d: '4800000EAA', p: '1-8' }));
    const r = applyChanges(base, p.rows);
    expect(r.problems.map((x) => x.row)).toEqual([2]);
    expect(r.problems[0].message).toMatch(/CHECK/);
  });

  it('notes a Change that changes nothing', () => {
    const r = apply(sheet({ act: 'Change', id: 'R00003', v: '1234' }));
    expect(r.applied).toEqual([]);
    expect(r.notes[0].message).toMatch(/nothing to change/);
  });

  it('marks a new row checked against the PDF as 2x with a note, only when the check is solid', () => {
    const add = (i: string) => ({ act: 'Add', m: 'XX-100', l: 'en', g: 'General', i, v: '1800', u: 'mm', d: '4800000EAA', p: '1-8' });
    const checks = new Map<number, RowCheckResult>([
      [2, { mark: 'ok', solid: true }],
      [3, { mark: 'ok', solid: false }],
      [4, { mark: 'warn', solid: false }],
    ]);
    const r = apply(sheet(add('Height A'), add('Height B'), add('Height C')), checks);
    const out = recsOf(r.next).filter((x) => x.i.startsWith('Height'));
    expect(out.map((x) => x.s)).toEqual(['2x', 'ed', 'ed']);
    expect(out[0].n).toMatch(/Checked against the PDF \(4800000EAA p\.1-8\) on 2026-12-15/);
    expect(out[0].upd).toBe('2026-12-15');
    expect(out[1].n).toBe('');
  });

  it('a later edit of a checked row clears the check note', () => {
    const first = apply(sheet({ act: 'Add', m: 'XX-100', l: 'en', i: 'Height', v: '1800', d: '4800000EAA', p: '1-8' }), new Map([[2, { mark: 'ok', solid: true }]]));
    const id = first.applied[0].id;
    const p = parseChangeSheet(sheet({ act: 'Change', id, v: '1850' }));
    const second = applyChanges(first.next!, p.rows, { today: '2026-12-16' });
    expect(recsOf(second.next).find((x) => x.id === id)).toMatchObject({ s: 'ed', n: '', upd: '2026-12-16' });
  });
});

describe('change sheet: workbooks', () => {
  it('the template parses with only its examples, which are skipped', () => {
    const [changes, instructions] = templateSheets(5);
    const table = changes.data.map((r) => r.map((c) => (c && typeof c === 'object' ? (c.value ?? '') : (c ?? ''))));
    const p = parseChangeSheet(table);
    expect(p.problems).toEqual([]);
    expect(p.rows).toEqual([]);
    expect(p.notes[0].message).toMatch(/3 example/);
    expect(instructions.sheet).toBe('Instructions');
  });

  it("a machine's rows parse back as unchanged rows that apply to nothing", () => {
    const [changes] = machineSheets(base, 'XX-100', 2);
    const table = changes.data.map((r) => r.map((c) => (c && typeof c === 'object' ? (c.value ?? '') : (c ?? ''))));
    const p = parseChangeSheet(table);
    expect(p.rows).toHaveLength(5);
    const r = applyChanges(base, p.rows);
    expect(r.problems).toEqual([]);
    expect(r.applied).toEqual([]);
  });
});
