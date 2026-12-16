import { describe, expect, it } from 'vitest';
import { compile, diff, ensureIds, parseSheet, sheetRows, toRecords, type SpecData } from './specSheet';

const tiny: SpecData = {
  cols: ['m', 'e', 'l', 'g', 'i', 'o', 'v', 'u', 'r', 'd', 'p', 'x', 's', 'c'],
  rows: [
    ['XX-100', '', 'en', 'Capacity', 'Max. bar size', '', '50', 'mm', '', '4800000EAA', '1-1', '棒材作業能力 = 50 (4800000JAA p.1-1)', 'ej', ''],
    ['XX-100', '', 'ja', '能力', '棒材作業能力', '', '50', 'mm', '', '4800000JAA', '1-1', 'Max. bar size = 50 (4800000EAA p.1-1)', 'ej', ''],
    ['XX-100', '', 'en', 'General', 'Machine weight', '', '1234', 'kg', '', '4800000EAA', '1-8', '', '2x', ''],
  ],
  site: { 'XX-100': 'xx-100' },
};

describe('spec workbook', () => {
  it('pairs rows by their other-manual text', () => {
    const recs = ensureIds(toRecords(tiny));
    expect(recs.map((r) => r.id)).toEqual(['R00001', 'R00002', 'R00003']);
    expect(recs[0].pair).toBe('R00002');
    expect(recs[1].pair).toBe('R00001');
    expect(recs[2].pair ?? '').toBe('');
  });

  it('round-trips through the sheet unchanged', () => {
    const { recs, problems } = parseSheet(sheetRows(tiny, 'en'));
    expect(problems).toEqual([]);
    const before = ensureIds(toRecords(tiny));
    expect(diff(before, recs)).toEqual({ added: [], removed: [], changed: [] });
  });

  it('reads Japanese headers', () => {
    const { recs, problems } = parseSheet(sheetRows(tiny, 'ja'));
    expect(problems).toEqual([]);
    expect(recs).toHaveLength(3);
  });

  it('marks an edited value and rebuilds the other-manual text', () => {
    const table = sheetRows(tiny, 'en');
    table[1][7] = '65'; // EN bar size 51 -> 65
    const { recs } = parseSheet(table);
    const out = toRecords(compile(tiny, recs, '2026-12-15'));
    expect(out[0].v).toBe('65');
    expect(out[0].s).toBe('ed');
    expect(out[0].upd).toBe('2026-12-15');
    expect(out[1].s).toBe('2x'); // the Japanese row is no longer "same in both"
    expect(out[1].x).toBe('Max. bar size = 65 (4800000EAA p.1-1)');
  });

  it('adds new rows with fresh IDs', () => {
    const table = sheetRows(tiny, 'en');
    table.push(['', 'XX-100', '', 'en', 'General', 'Floor space', '', '1000×1000', 'mm', '', '4800000EAA', '1-8', '', '', '', '', '', '', '']);
    const { recs, problems } = parseSheet(table);
    expect(problems).toEqual([]);
    const out = toRecords(compile(tiny, recs, '2026-12-15'));
    expect(out[3].id).toBe('R00004');
    expect(out[3].s).toBe('ed');
  });

  it('reports bad rows with their Excel row number', () => {
    const table = sheetRows(tiny, 'en');
    table[2][3] = 'jp';
    table[3][7] = '';
    table[3][0] = 'R00001';
    const { problems } = parseSheet(table);
    expect(problems.map((p) => p.row)).toEqual([3, 4, 4]);
  });

  it('catches a page or value that Excel turned into a date', () => {
    const table: unknown[][] = sheetRows(tiny, 'en');
    table[1][11] = new Date('2026-01-02');
    expect(parseSheet(table).problems.map((p) => p.row)).toEqual([2]);
  });

  it('refuses a sheet without the required columns', () => {
    const { problems } = parseSheet([['Machine', 'Item'], ['XX-100', 'x']]);
    expect(problems.length).toBeGreaterThan(0);
  });
});

// The real table is private and not in the repo; this runs only where a local copy exists.
const files = import.meta.glob('../data/private/specTable.json', { eager: true, import: 'default' });
const local = files['../data/private/specTable.json'] as SpecData | undefined;
describe.skipIf(!local)('the real spec table', () => {
  const data = local!;

  it('round-trips all rows and keeps every other-manual link', () => {
    const table = sheetRows(data, 'ja');
    const { recs, problems } = parseSheet(table);
    expect(problems).toEqual([]);
    const out = compile(data, recs);
    const a = toRecords(data);
    const b = toRecords(out);
    expect(b).toHaveLength(a.length);
    let same = 0;
    let lost = 0;
    a.forEach((r, i) => {
      for (const k of ['m', 'l', 'i', 'v', 'u', 'd', 'p', 's', 'c']) expect(b[i][k] ?? '').toBe(r[k] ?? '');
      if (r.x && b[i].x === r.x) same++;
      else if (r.x && !b[i].x) lost++;
    });
    const withX = a.filter((r) => r.x).length;
    expect(lost).toBe(0);
    expect(same).toBe(withX);
  });
});

describe('a whole-table upload with new checked rows', () => {
  it('keeps the status of new rows that come with their own ID, and marks rows added without one "ed"', () => {
    const base = toRecords({ ...tiny, cols: tiny.cols, rows: tiny.rows });
    const withIds = ensureIds(base);
    const added = [
      ...withIds,
      { id: 'R90001', m: 'XX-100', e: '', l: 'en', g: 'Installation conditions', i: 'Breaker rated current', o: '', v: '100 or more', u: 'A', r: '', d: '4800000EAA', p: '9-1', s: '2x', pair: 'R90002' },
      { id: 'R90002', m: 'XX-100', e: '', l: 'ja', g: '設置条件', i: 'ブレーカ定格電流', o: '', v: '100以上', u: 'A', r: '', d: '4800000JAA', p: '9-1', s: 'tx', pair: 'R90001' },
      { m: 'XX-100', e: '', l: 'en', g: 'Installation conditions', i: 'Fuse capacity', o: '', v: '250', u: 'A', r: '', d: '4800000EAA', p: '9-2', s: '2x' },
    ];
    const whole = toRecords(compile(tiny, added, '2026-12-16', { trustGenerated: true }));
    expect(whole.slice(3).map((r) => r.s)).toEqual(['2x', 'tx', 'ed']);
    expect(whole[3].x).toBe('ブレーカ定格電流 = 100以上 (4800000JAA p.9-1)');
    expect(whole.slice(0, 3).map((r) => r.s)).toEqual(['ej', 'ej', '2x']);
    // a change sheet (no trust): new rows are staff edits
    expect(toRecords(compile(tiny, added, '2026-12-16')).slice(3).map((r) => r.s)).toEqual(['ed', 'ed', 'ed']);
  });
});

describe('generated rows (status cat / dv)', () => {
  const gen: SpecData = {
    cols: ['id', 'm', 'e', 'l', 'g', 'i', 'o', 'v', 'u', 'r', 'd', 'p', 's'],
    rows: [['R00001', 'XX-100', '', 'en', 'Machine configuration', 'Tailstock', '', 'None', '', '', 'E9999', '1', 'cat']],
  };
  it('keeps the status of new generated rows and of a whole-table upload, and marks a change-sheet edit "ed"', () => {
    const added = compile(gen, [...toRecords(gen), { m: 'XX-100', e: '', l: 'en', g: 'Machine configuration', i: 'Y axis', o: '', v: 'Upper turret: standard', u: '', r: '', d: 'E9999', p: '1', s: 'cat' }], '2026-12-16');
    expect(toRecords(added).map((r) => r.s)).toEqual(['cat', 'cat']);
    const edited = [{ ...toRecords(gen)[0], v: 'Option' }];
    expect(toRecords(compile(gen, edited, '2026-12-16'))[0].s).toBe('ed');
    expect(toRecords(compile(gen, edited, '2026-12-16', { trustGenerated: true }))[0].s).toBe('cat');
  });
});
