// The spec page's display formatter: units read normally, and no figure from the manual is ever lost.
import { describe, expect, it } from 'vitest';
// The private spec table, when a local copy exists (CI skips the tests that need it).
const files = import.meta.glob('../data/private/specTable.json', { eager: true, import: 'default' });
const raw = files['../data/private/specTable.json'];
import { decode, type SpecRow } from '../lib/specSearch';
import { cleanRemarks, convertsTo, figures, footnoteMarks, formatText, formatValue, imperialMismatch, labelCase, localLabel, optionLines, questionLang, sameFigures, shownLabels, splitUnit, tidy, unitFactor } from './specFormat';

const plain = (s: string) => s.replace(/ /g, ' ');
const f = (v: string, u: string) => plain(formatText(v, u));

// Made-up values throughout (no figure from a real manual): the formats the manuals print, with other numbers.
describe('formatValue', () => {
  it('pairs each metric figure with its unit, imperial second', () => {
    expect(f('435 [114.93]', 'L [gal]')).toBe('435 L (114.93 gal)');
    expect(f('15×2 [3.96×2]', 'L [gal]')).toBe('15×2 L (3.96×2 gal)');
    expect(f('265 (70.01)', 'L (gal.)')).toBe('265 L (70.01 gal)');
    expect(f('3600 [7937]', 'kg [lbs]')).toBe('3600 kg (7937 lbs)');
    expect(f('172 (6.77)', 'mm(in)')).toBe('172 mm (6.77 in)');
    expect(f('Max. 700 [27.56] Min. 150 [5.91]', 'mm [in]')).toBe('Max. 700 mm (27.56 in) Min. 150 mm (5.91 in)');
    expect(f('3 [0.79] (effective: 2.5 [0.66 gal.])', 'L [gal]')).toBe('3 L (0.79 gal) (effective: 2.5 L (0.66 gal))');
    expect(f('φ47: 152(6), 203 (8)', 'mm (in)')).toBe('φ47: 152 mm (6 in), 203 mm (8 in)');
    expect(f('58 (2.28)', 'φmm(in)')).toBe('φ58 mm (2.28 in)');
    expect(f('35 (9.25)', 'L(gal) /min')).toBe('35 L/min (9.25 gal/min)');
    expect(f('±85 (±3.35)', 'mm (in)')).toBe('±85 mm (±3.35 in)');
    expect(f('203 (8)(L side) 152 (6)(R side)', 'mm (in)')).toBe('203 mm (8 in) (L side) 152 mm (6 in) (R side)');
    expect(f('Max.900 (35.43)/Min.150 (5.91)', 'mm(in)')).toBe('Max.900 mm (35.43 in) / Min.150 mm (5.91 in)');
    expect(f('sq.20 [0.7874]: Europe sq.19.05 [0.7500]: USA', 'mm [in]')).toBe('sq.20 mm (0.7874 in): Europe sq.19.05 mm (0.7500 in): USA');
    expect(f('4600 × 2300 (181.1×90.6)', 'mm×mm (in×in)')).toBe('4600 × 2300 mm (181.1×90.6 in)');
  });

  it('takes the imperial bracket type from the unit, and checks every pair numerically', () => {
    // parentheses are metric here, only the square brackets are inches
    expect(f('±150 (300) [±5.9055 (11.8110)]', 'mm [in]')).toBe('±150 (300) mm (±5.9055 (11.8110) in)');
    expect(f('42 (51) [1.6535 (2.0079)]', 'mm [in]')).toBe('42 (51) mm (1.6535 (2.0079) in)');
    // square brackets are metric here, the parentheses are inches
    expect(f('300 [±150] (11.81[±5.91])', 'mm (in)')).toBe('300 [±150] mm (11.81[±5.91] in)');
    // not a conversion: as printed, the unit once
    expect(f('8/7(8)', 'mm (in)')).toBe('8/7(8) mm (in)');
    expect(f('1350 (58.12)', 'mm (in)')).toBe('1350 (58.12) mm (in)');
    expect(imperialMismatch('1350 (58.12)', 'mm (in)')).toBe(true);
    expect(imperialMismatch('1300 (51.18)', 'mm (in)')).toBe(false);
    // nominal sizes are the inch figure rounded
    expect(f('229 [9]', 'mm [in]')).toBe('229 mm (9 in)');
  });

  it('marks the imperial part as secondary', () => {
    expect(formatValue('435 [114.93]', 'L [gal]').map((s) => s.k)).toEqual(['v', 'u', 'alt']);
  });

  it('writes single units normally', () => {
    expect(f('3800', 'min-1')).toBe('3800 min⁻¹');
    expect(f('2700', 'kg [lbs]')).toBe('2700 kg');
    expect(f('14', 'm3')).toBe('14 m³');
    expect(f('0.004以内', 'mm')).toBe('0.004 mm以内');
    expect(f('40 (50Hz) /48 (60Hz)', 'L/min')).toBe('40 (50Hz) /48 (60Hz) L/min');
  });

  it('falls back safely', () => {
    expect(f('Not equipped', 'kg [lbs]')).toBe('Not equipped');
    expect(f('152 mm (6”), 203 mm (8”)', 'mm(in)')).toBe('152 mm (6”), 203 mm (8”)');
    expect(f('X3-7', '')).toBe('X3-7');
    expect(f('ATC 30 spec.', 'kg (lbs.)')).toBe('ATC 30 spec.');
    expect(f('Within 0.004', 'mm')).toBe('Within 0.004 mm');
    expect(f('13/9 (30 min)', 'kW')).toBe('13/9 (30 min) kW');
  });

  it.skipIf(!raw)('never loses a figure, over every value in the spec table', () => {
    const { rows } = decode(raw as never);
    expect(rows.filter((r) => r.ver !== 'cat' && r.ver !== 'dv').length).toBe(11627); // the manual rows (spec tables, installation and NC chapters)
    const bad: string[] = [];
    for (const r of rows) {
      const src = tidy(r.value);
      const out = formatText(src, r.unit);
      const have = new Map<string, number>();
      for (const d of out.match(/\d+/g) ?? []) have.set(d, (have.get(d) ?? 0) + 1);
      for (const d of src.match(/\d+/g) ?? []) {
        const n = have.get(d) ?? 0;
        if (n === 0) bad.push(`${r.value} | ${r.unit} -> ${out}`);
        have.set(d, n - 1);
      }
      // nothing glued: a unit never touches a digit or letter directly
      if (/[A-Za-z] ?\( /.test(out)) bad.push(`glued: ${out}`);
    }
    expect(bad.slice(0, 10)).toEqual([]);
  });

  it.skipIf(!raw)('gives an imperial unit only to a figure that is the metric figure converted, over every value', () => {
    const { rows } = decode(raw as never);
    const bad: string[] = [];
    let checked = 0;
    for (const r of rows) {
      const segs = formatValue(tidy(r.value), r.unit);
      const dual = splitUnit(r.unit);
      segs.forEach((s, i) => {
        if (s.k !== 'alt') return;
        checked++;
        const metric = segs[i - 2]?.t ?? '';
        const imperial = s.t.replace(/^ \(|\)$/g, '');
        const factor = dual ? unitFactor(dual.u1, dual.u2) : null;
        // independent of the formatter: every figure of the imperial part against the metric part
        const nums = (x: string) => (x.match(/\d+(?:\.\d+)?/g) ?? []).map(Number);
        const a = nums(metric);
        const b = nums(imperial);
        const ok =
          factor !== null &&
          a.length === b.length &&
          a.every((x, j) => {
            const want = x * factor;
            const dec = (String(b[j]).split('.')[1] ?? '').length;
            return x === b[j] || Math.abs(b[j] - want) <= Math.max(0.03 * want, 0.5 * 10 ** -dec) + 1e-9;
          });
        if (!ok || !convertsTo(metric, imperial, factor ?? 0)) bad.push(`${r.model} ${r.item}: ${r.value} | ${r.unit} -> ${segs.map((x) => x.t).join('')}`);
      });
    }
    expect(checked).toBeGreaterThan(1000);
    expect(bad.slice(0, 10)).toEqual([]);
  });
});

describe('labels and notes', () => {
  it('puts all-caps labels in sentence case, keeping axis letters and abbreviations', () => {
    expect(labelCase('COOLANT UNIT')).toBe('Coolant unit');
    expect(labelCase('MAX. BAR SIZE (ROUND BAR)')).toBe('Max. bar size (round bar)');
    expect(labelCase('ATC MAGAZINE MOTOR')).toBe('ATC magazine motor');
    expect(labelCase('AXIS TRAVEL (X1/Z2 AXIS)')).toBe('Axis travel (X1/Z2 axis)');
    expect(labelCase('R-SPINDLE SPEED')).toBe('R-spindle speed');
    expect(labelCase('Coolant unit')).toBe('Coolant unit');
    expect(labelCase('MATA-BEI (OP)')).toBe('MATA-BEI (OP)');
    expect(labelCase('切削油')).toBe('切削油');
  });

  it('drops bare footnote markers from table notes', () => {
    expect(cleanRemarks('9)')).toBe('');
    expect(cleanRemarks('又兵衛無し仕様5)')).toBe('又兵衛無し仕様');
    expect(tidy('早送り速度 (Y2 軸)')).toBe('早送り速度 (Y2軸)');
    expect(cleanRemarks('2) 3) 4)')).toBe('');
    expect(cleanRemarks('31) Total weight on the floor')).toBe('Total weight on the floor');
    expect(cleanRemarks('φ47 only 2) 3) 4)')).toBe('φ47 only');
    expect(cleanRemarks('Accomplished by ISO230/1')).toBe('Accomplished by ISO230/1');
    expect(cleanRemarks('XB-300 (φ70, φ 75)')).toBe('XB-300 (φ70, φ 75)');
  });

  it('compares figures across manuals without the conversions', () => {
    expect(figures('265 (70.01)')).toBe(figures('265'));
    expect(figures('Within 0.004 (0.0002)')).toBe(figures('0.004以内'));
    expect(figures('X3-7')).not.toBe(figures('X2-7'));
  });

  it('sees the same figures written per frequency in two formats (no false EN/JP warning)', () => {
    // made-up figures, the two manuals' formats
    expect(sameFigures('60Hz: 12(3.2) 50Hz: 10(2.6)', '12/10 (60Hz/50Hz)')).toBe(true);
    expect(sameFigures('10 (50Hz) /12 (60Hz)', '12/10 (60Hz/50Hz)')).toBe(true);
    expect(sameFigures('60Hz: 12(3.2) 50Hz: 10(2.6)', '12/9 (60Hz/50Hz)')).toBe(false);
    expect(sameFigures('30(50Hz) / 20(60Hz)', '30(50Hz) 25(60Hz)')).toBe(false);
    expect(sameFigures('30 (1.18)', '35')).toBe(false);
  });

  it('reads the question language', () => {
    expect(questionLang('XX-100の機械質量')).toBe('ja');
    expect(questionLang('XX-100 coolant tank')).toBe('en');
  });
});

// Made-up rows (no real spec values): option columns and their labels.
const row = (option: string, value: string, lang: 'en' | 'ja' = 'en', remarks = ''): SpecRow => ({
  model: 'M', edition: '', lang, group: 'G', item: 'I', option, value, unit: 'kW', remarks, doc: 'D', page: '1', other: '', ver: 'ej', conflict: '', conflictJa: '', xs: '', updated: '',
});

describe('option columns', () => {
  it('reads a dash as "none here", never as a column label', () => {
    const ls = optionLines([row('col1', '−'), row('col2', '9/8'), row('col3', '7/6')]);
    expect(ls.every((l) => l.label !== '−')).toBe(true);
    expect(ls.flatMap((l) => l.cells.map((c) => c.value))).toEqual(['−', '9/8', '7/6']);
  });
  it('labels unlabelled columns with names found elsewhere, merged cells once', () => {
    const rows = [row('col1', '9/8'), row('col2', '7/6'), row('col3', '7/6'), row('col4', '−')];
    const labels = shownLabels({ labels: ['φ11仕様', 'φ22仕様 (R側OP)', 'φ22仕様 (R側OP)', 'φ33仕様 (OP)'], from: 'twin', lang: 'ja' }, 'en');
    expect(optionLines(rows, labels).map((l) => `${l.label}=${l.cells[0].value}`)).toEqual(['φ11=9/8', 'φ22 (R-side OP)=7/6', 'φ33 (OP)=−']);
  });
  it('names a bar-size column as the bar size, in the row’s language', () => {
    expect(shownLabels({ labels: ['φ11', 'φ22 (OP)'], from: 'bar', lang: 'en' }, 'en')!.labels).toEqual(['Bar φ11', 'Bar φ22 (OP)']);
    expect(shownLabels({ labels: ['φ11', 'φ22 (OP)'], from: 'bar', lang: 'ja' }, 'ja')!.labels).toEqual(['棒材φ11', '棒材φ22 (OP)']);
  });
  it('puts a label in the other language only when it can be put whole', () => {
    expect(localLabel('φ22仕様 (R側OP)', 'ja', 'en')).toBe('φ22 (R-side OP)');
    expect(localLabel('φ22 spec. (OP)', 'en', 'ja')).toBe('φ22仕様 (OP)');
    expect(localLabel('ATC多数本仕様', 'ja', 'en')).toBe('ATC多数本仕様');
  });
});

describe('table notes', () => {
  it('keeps the numbers of several numbered notes in one remark', () => {
    expect(cleanRemarks('11) 9/8 MOTOR-A 13)7/6 MOTOR-B')).toBe('11) 9/8 MOTOR-A 13) 7/6 MOTOR-B');
    expect(cleanRemarks('31) Total mass')).toBe('Total mass');
  });
  it('finds bare note markers, whose text is on the manual page', () => {
    expect(footnoteMarks([{ remarks: '10)' }])).toEqual(['10)']);
    expect(footnoteMarks([{ remarks: '2) 3) 4)' }, { remarks: '3)' }])).toEqual(['2)', '3)', '4)']);
    expect(footnoteMarks([{ remarks: 'S2 30min' }])).toEqual([]);
  });
});
