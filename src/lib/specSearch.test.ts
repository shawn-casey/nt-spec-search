// The spec search's word handling (no spec data here: the table is private, see src/data/private/).
import { describe, expect, it } from 'vitest';
import { asksQualifier, CONCEPT_BY_ID, decode, docKind, makeAsk, makeDetector, qualifierWords, detectConcept, fold, isLabelCell, labelWords, queryTerms, SpecIndex, toks } from './specSearch';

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

// ---- machine configuration (made-up machines: XX-100 with a manual, YY-50 with configuration and catalog rows only) ----

const COLS = ['m', 'e', 'l', 'g', 'i', 'o', 'v', 'u', 'r', 'd', 'p', 'x', 's'];
const row = (m: string, l: string, g: string, i: string, o: string, v: string, d: string, p: string, s: string, u = '') => [m, '', l, g, i, o, v, u, '', d, p, '', s];
const unit = (m: string, item: string, side: string, ch: string, axes: string) => [
  row(m, 'en', 'Machine configuration', item, 'Position', side, 'E9999', '1', 'cat'),
  row(m, 'en', 'Machine configuration', item, 'Type', 'Turret', 'E9999', '1', 'cat'),
  row(m, 'en', 'Machine configuration', item, 'Channel', ch, 'E9999', '1', 'cat'),
  row(m, 'en', 'Machine configuration', item, 'Axes', axes, 'E9999', '1', 'cat'),
];
const fake = decode({
  cols: COLS,
  site: {},
  built: '2026-12-16',
  rows: [
    row('XX-100', 'en', 'Upper turret', 'Number of tool stations', '', '12', '4800000EAA', '1-2', 'ej'),
    row('XX-100', 'en', 'Lower turret', 'Number of tool stations', '', '10', '4800000EAA', '1-2', 'ej'),
    row('XX-100', 'en', 'Capacity', 'Max. bar size', '', '42', '4800000EAA', '1-1', 'ej', 'mm'),
    row('XX-100', 'en', 'Machine configuration', 'Number of turrets / tool units', '', '2 turrets (upper and lower)', 'E9999', '1', 'cat'),
    ...unit('XX-100', 'Upper turret', 'Right side (R-spindle side, as seen from the front)', 'CH1', 'X, Y, Z'),
    ...unit('XX-100', 'Lower turret', 'Left side (L-spindle side, as seen from the front)', 'CH2', 'X, Z'),
    row('XX-100', 'en', 'Machine configuration', 'Y axis', '', 'Upper turret: standard; Lower turret: none', 'E9999', '1', 'cat'),
    row('XX-100', 'en', 'Machine configuration', 'Tailstock', '', 'None', 'Options-Guide-Ver.4.0', 'Tailstock', 'cat'),
    row('XX-100', 'en', 'Machine configuration', 'Total tool stations (all turrets)', '', '22 (upper turret 12 + lower turret 10)', '4800000EAA', '1-2', 'dv'),
    row('YY-50', 'en', 'Machine configuration', 'Number of turrets / tool units', '', '1 turret (upper)', 'example.com', 'products/yy-50', 'cat'),
    ...unit('YY-50', 'Upper turret', 'Centre (not on one side)', 'CH1', 'X, Z'),
    row('YY-50', 'en', 'Catalog specifications', 'Bar capacity', 'Standard', '51', 'E9999', '2', 'cat', 'mm'),
  ],
});
const fakeIndex = new SpecIndex(fake.rows);
const fakeAsk = makeAsk(fakeIndex, makeDetector(fakeIndex.models));
const lines = (q: string) => fakeAsk(q).main.map((h) => `${h.rows[0].item}: ${h.rows.map((r) => r.value).join(' | ')}`);

describe('machine configuration questions', () => {
  it('routes configuration questions, and leaves manual spec questions alone', () => {
    const id = (q: string) => detectConcept(q)?.id ?? null;
    expect(id('how many turrets')).toBe('cfg_turrets');
    expect(id('タレットは何個')).toBe('cfg_turrets');
    expect(id('top turret left or right')).toBe('cfg_position');
    expect(id('上タレットは右？左？')).toBe('cfg_position');
    expect(id('how many tool stations')).toBe('stations');
    expect(id('total tool stations')).toBe('cfg_total');
    expect(id('Y axis')).toBe('cfg_y');
    expect(id('Y axis travel')).toBe('travel');
    expect(id('does it have a tailstock')).toBe('cfg_tailstock');
    expect(id('tailstock stroke')).toBe('tailstock');
    expect(id('parts catcher')).toBe('cfg_catcher');
    expect(id('parts catcher max work size')).not.toBe('cfg_catcher');
    expect(id('live tool speed')).toBe('live_speed');
    expect(id('does it have live tooling')).toBe('cfg_live');
    expect(id('B axis range')).toBe('b_range');
    expect(id('how many channels')).toBe('cfg_channels');
    expect(id('hydraulic system')).not.toBe('cfg_channels');
  });
  it('answers from the configuration rows', () => {
    expect(lines('how many turrets on the XX-100')).toEqual([
      'Number of turrets / tool units: 2 turrets (upper and lower)',
      'Upper turret: Right side (R-spindle side, as seen from the front) | Turret | CH1 | X, Y, Z',
      'Lower turret: Left side (L-spindle side, as seen from the front) | Turret | CH2 | X, Z',
    ]);
    expect(lines('XX-100 top turret left or right')).toEqual(['Upper turret: Right side (R-spindle side, as seen from the front) | Turret | CH1 | X, Y, Z']);
    expect(lines('does the XX-100 have a tailstock')).toEqual(['Tailstock: None']);
    expect(lines('XX-100 total tools')).toEqual(['Total tool stations (all turrets): 22 (upper turret 12 + lower turret 10)']);
  });
  it('says so when the question names a turret or side the machine does not have', () => {
    expect(fakeAsk('XX-100 upper turret on the left?').notes?.[0].en).toMatch(/upper turret is on the right side .*not on the left/);
    expect(fakeAsk('YY-50 lower turret left or right').notes?.[0].en).toMatch(/has no lower turret/);
  });
  it('keeps manual questions on manual rows', () => {
    const a = fakeAsk('XX-100 number of tool stations');
    expect(a.state).toBe('answer');
    expect(a.main.every((h) => h.rows[0].group !== 'Machine configuration')).toBe(true);
    expect(fakeAsk('XX-100 bar capacity').main[0].rows[0].doc).toBe('4800000EAA');
  });
  it('answers a machine with no manual from its catalog rows, and says "no table" for anything else', () => {
    expect(fakeIndex.hasManual('YY-50')).toBe(false);
    expect(fakeAsk('YY-50 bar capacity').main[0].rows[0].value).toBe('51');
    expect(fakeAsk('YY-50 spindle speed').state).toBe('no-table');
    expect(fakeAsk('YY-50 how many turrets').main[0].rows[0].value).toBe('1 turret (upper)');
  });
  it('knows the Options Guide and web pages as documents', () => {
    expect(docKind('Options-Guide-Ver.4.0')).toBe('guide');
    expect(docKind('nakamura-tome.com')).toBe('web');
    expect(docKind('E0701')).toBe('catalog');
  });
});

// ---- installation conditions, NC specifications, spindle–motor combinations (made-up machines ZZ-200 and ZZ-10) ----
const chapter = decode({
  cols: COLS,
  site: {},
  built: '2026-12-16',
  rows: [
    row('ZZ-200', 'en', 'Power requirements', 'Power supply', '', '30.0 (35.0)', '4800001EAA', '1-6', 'ej', 'kVA'),
    row('ZZ-200', 'en', 'Power requirements', 'Air pressure supply', '', '0.5 to 0.7', '4800001EAA', '1-6', 'ej', 'MPa'),
    row('ZZ-200', 'en', 'Lower turret', 'Number of tool stations', '', '10', '4800001EAA', '1-2', 'ej'),
    row('ZZ-200', 'en', 'Installation conditions', 'Ambient temperature range (machine installation site)', '', '0 to 40', '4830001EAA', '1-1', '2x', '°C'),
    row('ZZ-200', 'en', 'Installation conditions', 'Power requirements', 'L-spindle 15/11 kW', '33.0 (36.0)', '4830001EAA', '1-14', '2x', 'kVA'),
    row('ZZ-200', 'en', 'Installation conditions', 'Required current capacity', 'L-spindle 15/11 kW, input 200 V', '100 (110)', '4830001EAA', '1-14', '2x', 'A'),
    row('ZZ-200', 'en', 'Installation conditions', 'Required current capacity', 'L-spindle 15/11 kW, input 400 V', '50 (55)', '4830001EAA', '1-14', '2x', 'A'),
    row('ZZ-200', 'en', 'Installation conditions', 'Breaker rated current', 'All listed spindle motor combinations', '150 or more', '4830001EAA', '1-15', '2x', 'A'),
    row('ZZ-200', 'en', 'Installation conditions', 'Compressor: required flow volume (guideline)', '', 'At least 600', '4830001EAA', '1-20', 'tx', 'L/min'),
    row('ZZ-200', 'en', 'NC specifications', 'System', '', 'FANUC 0i-TF', '4800001EAA', '1-10', '2x'),
    row('ZZ-200', 'en', 'NC specifications', 'Controlled axes', '', '4 axes', '4800001EAA', '1-10', '2x'),
    row('ZZ-200', 'en', 'NC specifications', 'Simultaneously controlled axes', '', 'Upper turret: 3 axes / Lower turret: 2 axes', '4800001EAA', '1-10', '2x'),
    row('ZZ-200', 'en', 'NC specifications', 'Environmental requirements: Temperature', '', '0 to 40', '4800001EAA', '1-16', '2x', '°C'),
    row('ZZ-200', 'en', 'NC specifications', 'Environmental requirements: Humidity relative', '', 'Less than 75', '4800001EAA', '1-16', '2x', '%'),
    row('ZZ-200', 'en', 'Spindle–motor combinations', 'Spindle diameter – spindle motor combination', 'L ϕ51 / R ϕ51', 'L 15/11 / R 11/7.5', '4800001EAA', '1-30', '2x', 'kW'),
    row('ZZ-200', 'en', 'Spindle–motor combinations', 'Spindle diameter – spindle motor combination', 'L ϕ65 / R ϕ51', 'L 18.5/15 / R 11/7.5', '4800001EAA', '1-30', '2x', 'kW'),
    row('ZZ-10', 'en', 'Machine configuration', 'Number of turrets / tool units', '', '1 turret (upper)', 'E9999', '1', 'cat'),
    row('ZZ-10', 'en', 'Installation conditions', 'Breaker rated current', 'Main spindle 11/7.5 kW', '100 or more', '4830002EAA', '2-1', '2x', 'A'),
  ],
});
const chIndex = new SpecIndex(chapter.rows);
const chAsk = makeAsk(chIndex, makeDetector(chIndex.models));

describe('installation conditions and NC specifications', () => {
  it('routes the new questions to their concepts', () => {
    const id = (q: string) => detectConcept(q)?.id ?? null;
    expect(id('breaker size')).toBe('breaker');
    expect(id('ブレーカ定格電流')).toBe('breaker');
    expect(id('current at 200 V')).toBe('current');
    expect(id('200Vでの所要電流')).toBe('current');
    expect(id('power supply cable size')).toBe('cable');
    expect(id('earth resistance')).toBe('ground');
    expect(id('ambient temperature')).toBe('ambient');
    expect(id('NC unit ambient temperature')).toBe('nc_env');
    expect(id('NC装置の周囲温度')).toBe('nc_env');
    expect(id('floor vibration limit')).toBe('floor_vib');
    expect(id('soil bearing capacity')).toBe('soil');
    expect(id('compressor flow')).toBe('air_flow');
    expect(id('air consumption')).toBe('air'); // not "air conditioning"
    expect(id('dew point')).toBe('air_quality');
    expect(id('how many controlled axes')).toBe('nc_axes');
    expect(id('同時制御軸数')).toBe('nc_simul');
    expect(id('least input increment')).toBe('nc_incr');
    expect(id('最小移動単位')).toBe('nc_cmd');
    expect(id('program memory')).toBe('nc_prog');
    expect(id('登録本数')).toBe('nc_progn');
    expect(id('display size')).toBe('nc_display');
    expect(id('Ethernet')).toBe('nc_io');
    expect(id('FANUC model')).toBe('nc');
    expect(id('spindle motor combination')).toBe('comb');
    expect(id('power supply voltage')).toBe('voltage');
    expect(id('how many kVA')).toBe('power');
  });
  it('keeps the spec table row first for kVA, and answers the installation questions from their rows', () => {
    expect(chAsk('ZZ-200 kVA').main[0].rows[0].value).toBe('30.0 (35.0)');
    expect(chAsk('ZZ-200 breaker').main[0].rows[0].value).toBe('150 or more');
    expect(chAsk('ZZ-200 compressor flow').main[0].rows[0].value).toBe('At least 600');
    expect(chAsk('ZZ-200 NC model').main[0].rows[0].value).toBe('FANUC 0i-TF');
    expect(chAsk('ZZ-200 how many controlled axes').main[0].rows[0].value).toBe('4 axes');
  });
  it('picks the option lines by the voltage or the spindle size asked', () => {
    expect(chAsk('ZZ-200 400V current').main[0].rows.map((r) => r.value)).toEqual(['50 (55)']);
    expect(chAsk('ZZ-200 current').main[0].rows).toHaveLength(2);
    expect(chAsk('ZZ-200 spindle motor combination φ65').main[0].rows.map((r) => r.value)).toEqual(['L 18.5/15 / R 11/7.5']);
  });
  it('reads a turret named in the question from the value of a simultaneous-axes row', () => {
    const a = chAsk('ZZ-200 simultaneous axes lower turret');
    expect(a.state).toBe('answer');
    expect(a.main[0].rows[0].item).toBe('Simultaneously controlled axes');
  });
  it('answers the machine installation temperature, with the NC unit limit beside it, never as the answer', () => {
    const a = chAsk('ZZ-200 ambient temperature');
    expect(a.main[0].rows[0].group).toBe('Installation conditions');
    expect(a.others.some((h) => h.alt && h.rows[0].group === 'NC specifications')).toBe(true);
    expect(chAsk('ZZ-200 NC unit temperature').main[0].rows[0].group).toBe('NC specifications');
    // no installation humidity row: the NC unit's is a choice, not the answer
    const h = chAsk('ZZ-200 humidity');
    expect(h.state).toBe('not-sure');
    expect(h.hits[0].rows[0].group).toBe('NC specifications');
  });
  it('reads "Y-axis spec" as an edition, not an axis the row must name', () => {
    expect(queryTerms('Y-axis spec breaker', CONCEPT_BY_ID.breaker).some((t) => t.src === 'Y')).toBe(false);
    expect(queryTerms('Y axis travel', CONCEPT_BY_ID.travel).some((t) => t.src === 'Y')).toBe(true);
  });
  it('does not count installation rows as a manual spec table', () => {
    expect(chIndex.hasManual('ZZ-10')).toBe(false);
    expect(chAsk('ZZ-10 breaker').state).toBe('answer');
    expect(chAsk('ZZ-10 spindle speed').state).toBe('no-table');
    expect(docKind('4830002EAA')).toBe('en');
    expect(docKind('4830002JAA')).toBe('ja');
  });
});
