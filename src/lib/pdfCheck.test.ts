import { describe, expect, it } from 'vitest';
import { checkRow, docFromFileName, findPages, itemWords, metricFigures, pdfFor, type PdfDoc } from './pdfCheck';

// A made-up two-page spec table, split into text items the way pdf.js returns them.
const pdf: PdfDoc = {
  file: '4800000EAA_p10-11.pdf',
  doc: '4800000EAA',
  pages: [
    { n: 1, label: '', items: ['1', ' ', 'SPECIFICATIONS', '\n', '1-2', '\n', 'Max. bar size', ' ', 'mm [in]', ' ', '42 [1.65]', '\n', 'Spindle speed', ' ', 'min', '-1', ' ', '45 to 6000', '\n', 'Runout in spindle radius di-', '\n', 'rection', ' ', 'Within 0.003 [0.0001]'] },
    { n: 2, label: '', items: ['APP', '－', '3', '\n', 'Machine weight', ' ', 'kg', ' ', '3,450', '\n', 'Number of spindle speeds', ' ', 'Stepless', '\n', 'Tank capacity', ' ', '115(30.38)'] },
  ],
};

describe('PDF check helpers', () => {
  it('takes the metric figures, not bracketed conversions', () => {
    expect(metricFigures('810 (31.89)')).toEqual(['810']);
    expect(metricFigures('Max. 820 [32.28]/Min.200 [7.87]')).toEqual(['820', '200']);
    expect(metricFigures('60Hz: 30(7.93) 50Hz: 25(6.61)')).toEqual(['60', '30', '50', '25']);
    expect(metricFigures('AC3φ200/220 (+10% to −15%)')).toEqual(['3', '200', '220', '10', '15']);
    expect(metricFigures('1,200')).toEqual(['1200']);
    expect(metricFigures('Stepless')).toEqual([]);
  });

  it('splits item names into words to look for', () => {
    expect(itemWords('Runout in spindle radius di- rection')).toEqual(['runout', 'spindle', 'radius', 'direction']);
    expect(itemWords('主軸回転速度')).toEqual(['主軸', '軸回', '回転', '転速', '速度']);
  });

  it('reads the manual number from the file name', () => {
    expect(docFromFileName('4800000EAA_p10-11.pdf')).toBe('4800000EAA');
    expect(docFromFileName('XX100 4800000JAA.pdf')).toBe('4800000JAA');
    expect(docFromFileName('scan.pdf', ['4800000EAA'])).toBe('');
    expect(docFromFileName('manual 4800000eaa rev2.pdf', ['4800000EAA'])).toBe('4800000EAA');
    expect(pdfFor('4800000eaa', [pdf])).toBe(pdf);
  });

  it('finds the page by its printed number, split over items or with a full-width dash', () => {
    expect(findPages(pdf, '1-2')).toMatchObject({ how: 'printed', pages: [{ n: 1 }] });
    expect(findPages(pdf, 'APP-3')).toMatchObject({ how: 'printed', pages: [{ n: 2 }] });
    expect(findPages(pdf, '9-9').how).toBe('search');
    const labelled: PdfDoc = { ...pdf, pages: pdf.pages.map((p, i) => ({ ...p, label: ['A', 'B'][i] })) };
    expect(findPages(labelled, 'B')).toMatchObject({ how: 'label', pages: [{ n: 2 }] });
  });
});

describe('PDF check of a row', () => {
  const row = (i: string, v: string, p: string, o = '') => ({ i, v, p, o, d: '4800000EAA' });

  it('✓ when the figures and the item are on the cited page', () => {
    const c = checkRow(row('Max. bar size', '42 [1.65]', '1-2'), pdf);
    expect(c).toMatchObject({ mark: 'ok', solid: true, how: 'printed', pdfPage: 1 });
    expect(checkRow(row('Machine weight', '3450', 'APP-3'), pdf)).toMatchObject({ mark: 'ok', solid: true });
    expect(checkRow(row('Runout in spindle radius direction', 'Within 0.003 [0.0001]', '1-2'), pdf).mark).toBe('ok');
    expect(checkRow(row('Number of spindle speeds', 'Stepless', 'APP-3'), pdf)).toMatchObject({ mark: 'ok', solid: true });
  });

  it('⚠ when a figure is wrong, naming the missing figure', () => {
    const c = checkRow(row('Max. bar size', '52 [2.05]', '1-2'), pdf);
    expect(c).toMatchObject({ mark: 'warn', solid: false, missing: ['52'] });
    expect(c.why.en).toMatch(/52 not on the page/);
    expect(c.why.ja).toMatch(/52 がページにありません/);
  });

  it('⚠ when the value is on another page than the one cited', () => {
    expect(checkRow(row('Machine weight', '3450', '1-2'), pdf).mark).toBe('warn');
  });

  it('⚠ when the item name is not on the page', () => {
    expect(checkRow(row('Coolant pump motor', '42', '1-2'), pdf)).toMatchObject({ mark: 'warn', itemFound: false });
  });

  it('found by searching every page is ✓ but never solid', () => {
    expect(checkRow(row('Machine weight', '3450', '7-7'), pdf)).toMatchObject({ mark: 'ok', solid: false, how: 'search', pdfPage: 2 });
  });

  it('an option heading not on the page keeps the row from being solid', () => {
    expect(checkRow(row('Max. bar size', '42 [1.65]', '1-2', 'φ51 (OP)'), pdf)).toMatchObject({ mark: 'ok', solid: false });
  });

  it('– without a PDF', () => {
    expect(checkRow(row('Max. bar size', '42', '1-2'), undefined).mark).toBe('none');
  });
});

describe('documents with no PDF check', () => {
  it('marks catalog, Options Guide and web rows "no PDF", even with a PDF of that name attached', async () => {
    const { checkRow } = await import('./pdfCheck');
    const pdf = { file: 'E0701.pdf', doc: 'E0701', pages: [{ n: 1, label: '', items: ['Turret 2'] }] };
    expect(checkRow({ i: 'Number of turrets', v: '2 turrets', d: 'E0701', p: '1' }, pdf).mark).toBe('none');
    expect(checkRow({ i: 'Tailstock', v: 'None', d: 'Options-Guide-Ver.4.0', p: 'Tailstock' }, undefined).why.en).toMatch(/No PDF check/);
  });
});
