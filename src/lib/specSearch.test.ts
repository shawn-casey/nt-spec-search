// The spec search's word handling (no spec data here: the table is private, see src/data/private/).
import { describe, expect, it } from 'vitest';
import { asksQualifier, CONCEPT_BY_ID, qualifierWords, detectConcept, fold, isLabelCell, labelWords, queryTerms, toks } from './specSearch';

const srcs = (q: string, c: string | null = null) => queryTerms(q, c ? CONCEPT_BY_ID[c] : null).filter((t) => !t.soft).map((t) => t.src);

describe('Japanese spelling variants', () => {
  it('folds okurigana and compound variants', () => {
    expect(fold('割出し精度')).toBe(fold('割出精度'));
    expect(fold('割り出し時間')).toBe(fold('割出時間'));
    expect(fold('工具取り付け本数')).toBe('工具取付本数');
    expect(fold('工具取付け本数')).toBe('工具取付本数');
    expect(fold('早送り速度')).toBe(fold('早送速度'));
    expect(fold('モーター')).toBe('モータ');
    expect(fold('主軸の端面の振れ')).not.toBe(fold('振り'));
  });
  it('does not pair characters across の', () => {
    expect(toks('ベッド上の振り')).not.toContain('の振');
  });
});

describe('the answer gate: the words a row must say', () => {
  it('drops question words, machine-free fillers and generic words', () => {
    expect(srcs('could you tell me the max capacity please')).toEqual([]);
    expect(srcs('coolant pump capacity')).toEqual(['coolant', 'pump']);
  });
  it('keeps unit qualifiers', () => {
    expect(srcs('lower turret tool count')).toEqual(expect.arrayContaining(['lower', 'turret', 'tool']));
    expect(srcs('ATC magazine how many tools')).toEqual(expect.arrayContaining(['atc', 'magazine', 'how many', 'tool']));
    expect(srcs('下刃物台の工具本数')).toEqual(expect.arrayContaining(['下刃物台', '工具本数']));
  });
  it('splits Japanese questions at particles and drops question wording', () => {
    expect(srcs('B軸の割出精度を教えてください')).toEqual(expect.arrayContaining(['B', '割出精度']));
    expect(srcs('B軸の割出精度を教えてください')).not.toContain('教えて');
  });
  it('lets the concept cover its own words on its rows', () => {
    const t = queryTerms('how fast does the spindle spin', CONCEPT_BY_ID.spin_speed);
    expect(t.find((x) => x.src === 'spin')?.byConcept).toBe(true);
    expect(t.find((x) => x.src === 'spindle')?.byConcept).toBe(false); // the row must say spindle itself
    expect(queryTerms('how many tool stations', CONCEPT_BY_ID.stations).find((x) => x.src === 'station')?.byConcept).toBe(true);
  });
  it('reads "delivery" as delivery, not as live tooling', () => {
    expect(detectConcept('coolant pump delivery')?.id ?? null).not.toBe('live_speed');
    expect(detectConcept('live tool speed')?.id).toBe('live_speed');
  });
  it('knows NC questions, and does not take "weight (including NC unit)" for one', () => {
    expect(detectConcept('which NC control')?.id).toBe('nc');
    expect(CONCEPT_BY_ID.nc.rowNot?.test('general › weight (including nc unit)')).toBe(true);
  });
});

describe('qualifiers: a row that is a different spec', () => {
  it('splits Japanese compound labels into their words', () => {
    expect(labelWords('主軸ロック制動トルク')).toEqual(expect.arrayContaining(['主軸', 'ロック', '制動', 'トルク']));
  });
  it('names the words that make the qualifier', () => {
    expect(qualifierWords('主軸ロック制動トルク', ['lock'])).toEqual(['ロック', '制動']);
    expect(qualifierWords('Spindle lock braking torque', ['lock'])).toEqual(['lock', 'braking']);
  });
  it('knows when the question asks for the qualifier', () => {
    expect(asksQualifier('lock', '主軸トルク')).toBe(false);
    expect(asksQualifier('lock', 'spindle torque')).toBe(false);
    expect(asksQualifier('lock', 'spindle lock torque')).toBe(true);
    expect(asksQualifier('lock', '主軸ロックのトルク')).toBe(true);
    expect(asksQualifier('lock', 'braking torque')).toBe(true);
    expect(asksQualifier('maxmin', 'chuck pressure')).toBe(false);
    expect(asksQualifier('maxmin', 'max chuck pressure')).toBe(true);
  });
});

describe('spelling variants and synonyms', () => {
  it('folds ねじ/ネジ and コンベヤ/コンベア', () => {
    expect(fold('ボールねじ')).toBe(fold('ボールネジ'));
    expect(fold('チップコンベヤ')).toBe(fold('チップコンベア'));
  });
  it('drops question wording, comparisons and units from the words a row must say', () => {
    expect(srcs('電源容量 50Hzの場合')).not.toEqual(expect.arrayContaining(['場合']));
    expect(srcs('power supply at 60Hz')).not.toContain('hz');
    expect(srcs('compare spindle power vs')).not.toEqual(expect.arrayContaining(['compare']));
    expect(srcs('is the chip conveyor standard or an option')).toEqual(['chip', 'conveyor']);
  });
  it('splits a question at a generic word between two words', () => {
    expect(srcs('パーツキャッチャ最大ワーク')).toEqual(['パーツキャッチャ', 'ワーク']);
  });
  it('treats "type" and "kind of" as a preference, not a requirement', () => {
    const t = queryTerms('what kind of turret', null);
    expect(t.find((x) => x.src === 'type')?.soft).toBe(true);
    expect(srcs('タレット形式')).toEqual(['タレット']);
  });
  it('maps 右主軸 to the R spindle and installation size to the floor space', () => {
    expect(queryTerms('右主軸の最高回転数', CONCEPT_BY_ID.spin_speed).find((x) => x.src === '右主軸')?.qual).toBe('sub');
    expect(detectConcept('installation size')?.id).toBe('floor');
    expect(detectConcept('設置寸法(幅×奥行)')?.id).toBe('floor');
  });
  it('reads a dash cell as a value', () => {
    expect(isLabelCell('−')).toBe(false);
    expect(isLabelCell('Standard')).toBe(true);
  });
});
