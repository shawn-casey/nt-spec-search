import { describe, expect, it } from 'vitest';
import { manualDiffs } from './manualDiffs';

const cols = ['id', 'm', 'e', 'l', 'g', 'i', 'o', 'v', 'u', 'r', 'd', 'p', 's', 'pair', 'x', 'c', 'cj', 'xs', 'upd', 'n'];
const row = (o: Record<string, string>) => cols.map((c) => o[c] ?? '');

// Made-up machines and values: the real table is private.
const data = {
  cols,
  rows: [
    row({ id: 'R1', m: 'AB-1', l: 'en', g: 'Tank capacity', i: 'Hydraulic unit', v: '40 (10.57)', u: 'L (gal)', d: 'E1', p: 'APP-7', s: 'cf', pair: 'R2', c: 'AB-1 hydraulic tank: 40 L (EN) vs 35 L (JP)', cj: 'AB-1 油圧タンク：英語版 40 L、日本語版 35 L' }),
    row({ id: 'R2', m: 'AB-1', l: 'ja', g: 'タンク容量', i: '油圧ユニット', v: '35', u: 'L', d: 'J1', p: '付録-6', s: 'cf', pair: 'R1', c: 'AB-1 hydraulic tank: 40 L (EN) vs 35 L (JP)', cj: 'AB-1 油圧タンク：英語版 40 L、日本語版 35 L' }),
    row({ id: 'R3', m: 'AB-1', l: 'en', g: 'Tank capacity', i: 'Coolant', v: '200', u: 'L', d: 'E1', p: 'APP-7', s: 'ej' }),
    row({ id: 'R4', m: 'CD-2', e: 'operation manual table', l: 'en', g: 'Axis feed', i: 'Axis travel (Z1)', o: 'col1', v: '825', u: 'mm', d: 'E2', p: '17-1', s: 'cf', c: 'EN E2 p.17-1: 825 | JA J2 p.17-1: 1005', cj: '英語版 E2 p.17-1: 825 | 日本語版 J2 p.17-1: 1005' }),
    row({ id: 'R5', m: 'CD-2', e: 'operation manual table', l: 'en', g: 'Axis feed', i: 'Axis travel (Z2)', o: 'col1', v: '1050', u: 'mm', d: 'E2', p: '17-1', s: 'cf', c: 'EN E2 p.17-1: 825 | JA J2 p.17-1: 1005', cj: '英語版 E2 p.17-1: 825 | 日本語版 J2 p.17-1: 1005' }),
  ],
};

describe('manualDiffs', () => {
  const d = manualDiffs(data);
  it('makes one difference per conflict note, and skips rows that agree', () => {
    expect(d.map((x) => x.machine)).toEqual(['AB-1', 'CD-2']);
  });
  it('puts the English and Japanese rows side by side, with manual and page', () => {
    expect(d[0].en?.item).toBe('Hydraulic unit');
    expect(d[0].en?.values[0].text.replace(/\s/g, ' ')).toBe('40 L (10.57 gal)');
    expect(d[0].en?.source).toBe('E1 p.APP-7');
    expect(d[0].ja?.values[0].text.replace(/\s/g, ' ')).toBe('35 L');
    expect(d[0].ja?.source).toBe('J1 p.付録-6');
  });
  it('drops the machine name from the note, and hides notes that only repeat the values', () => {
    expect(d[0].note).toEqual({ en: 'hydraulic tank: 40 L (EN) vs 35 L (JP)', ja: '油圧タンク：英語版 40 L、日本語版 35 L' });
    expect(d[1].note).toEqual({ en: '', ja: '' });
  });
  it('labels each value by its item when the items differ, never by a bare column number', () => {
    expect(d[1].en?.values.map((v) => v.label)).toEqual(['Axis travel (Z1)', 'Axis travel (Z2)']);
    expect(d[1].en?.where).toBe('Axis feed');
    expect(d[1].ja).toBeNull();
  });
});
