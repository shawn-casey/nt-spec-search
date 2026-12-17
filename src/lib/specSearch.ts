// Spec search over the verified machine spec table (private: src/data/private/specTable.json locally, Cloudflare KV on the site).
// No AI, fully deterministic:
//   1. find the machine named in the question;
//   2. route the question to a known spec concept ("bar capacity", "spindle motor", ...) when it names one,
//      in English or Japanese, typos included;
//   3. rank that machine's table rows by keyword match (BM25), concept rows first;
//   4. decide whether the top row is a safe answer. When it is not, say so ("not sure", "no such row")
//      instead of showing an unrelated row as if it were the answer.
// Machine configuration questions ("how many turrets", "is the upper turret on the left or the right") are
// answered from the table's "Machine configuration / 機械構成" rows only (see cfgAnswer), and those rows never
// answer any other question, so they cannot take a manual spec question's answer.

// ed = edited by staff on the Update data page; cat = from the General Catalog, the Options Guide or a spec
// page (machine layout, options, catalog figures); dv = derived from manual rows already in the table
export type Verification = 'ej' | 'tx' | '2x' | '2n' | '2l' | 'eye' | 'br' | 'cf' | 'ed' | 'cat' | 'dv';

export interface SpecRow {
  model: string;
  edition: string;
  lang: 'en' | 'ja';
  group: string;
  item: string;
  option: string;
  value: string;
  unit: string;
  remarks: string;
  doc: string;
  page: string;
  other: string; // "item = value (doc p.page)" in the other language, if found
  ver: Verification;
  conflict: string; // English conflict note
  conflictJa: string; // Japanese conflict note ('cj'), '' when the data has none
  xs: string; // extra column ('xs'), '' when absent
  updated: string; // date of the last staff edit ('upd'), '' when never edited
  note?: string; // check note ('n'), e.g. "checked against the PDF on ..." for uploaded rows found on their page
}

export interface SpecData {
  rows: SpecRow[];
  site: Record<string, string>; // spec-table model name -> Learning Center model id
  built: string;
}

export function decode(raw: { cols: string[]; rows: string[][]; site: Record<string, string>; built: string }): SpecData {
  const ix = (c: string) => raw.cols.indexOf(c);
  const [m, e, l, g, i, o, v, u, r, d, p, x, s, c, cj, xs, upd, n] = ['m', 'e', 'l', 'g', 'i', 'o', 'v', 'u', 'r', 'd', 'p', 'x', 's', 'c', 'cj', 'xs', 'upd', 'n'].map(ix);
  // A column the data does not have (yet) reads as ''.
  const at = (a: string[], k: number) => (k >= 0 ? (a[k] ?? '') : '');
  return {
    site: raw.site,
    built: raw.built,
    rows: raw.rows.map((a) => ({
      model: at(a, m), edition: at(a, e), lang: at(a, l) as 'en' | 'ja', group: at(a, g), item: at(a, i), option: at(a, o), value: at(a, v),
      unit: at(a, u), remarks: at(a, r), doc: at(a, d), page: at(a, p), other: at(a, x), ver: at(a, s) as Verification, conflict: at(a, c),
      conflictJa: at(a, cj), xs: at(a, xs), updated: at(a, upd), note: at(a, n),
    })),
  };
}

const N = (s: string | undefined) => (s ?? '').normalize('NFKC');

/**
 * What kind of document a doc number is: 4800679JBE (J at position 8) = Japanese manual, E = English,
 * E0002 / E0701 = catalog, Options-Guide-Ver.4.0 = the Options Guide, a web address = a maker's or distributor's page.
 */
export type DocKind = 'ja' | 'en' | 'catalog' | 'guide' | 'web';
export function docKind(doc: string): DocKind {
  if (/^E\d{4}$/.test(doc)) return 'catalog';
  if (/^Options-Guide/i.test(doc)) return 'guide';
  if (/\.[a-z]{2,}(\/|$)/i.test(doc)) return 'web';
  if (doc[7] === 'J') return 'ja';
  return 'en';
}

/** Rows generated from the catalog, the Options Guide or a spec page (cat), or derived from manual rows (dv): not read from a manual. */
export const isGenerated = (r: { ver: string }) => r.ver === 'cat' || r.ver === 'dv';
/** The machine configuration rows: answered only by configuration questions. */
export const CFG_GROUPS = ['Machine configuration', '機械構成'];
export const isCfgRow = (r: { group: string }) => CFG_GROUPS.includes(r.group);

// ---- machine detection -----------------------------------------------------------------
export const mkey = (s: string) => N(s).toUpperCase().replace(/Ⅱ/g, 'II').replace(/[^A-Z0-9]/g, '');

export interface Detected {
  name: string; // the name as written in its source
  inTable: boolean; // false: a Learning Center machine with no spec table yet
}

export function makeDetector(tableModels: string[], siteModels: { name: string; table: string | null }[] = []) {
  // siteModels: Learning Center names; `table` is the spec-table machine they mean (TW-30 -> NEW TW-30), or null
  const alias = new Map<string, Detected>();
  const add = (written: string, d: Detected) => {
    for (const k of new Set([mkey(written), mkey(written).replace(/II/g, '2')])) {
      const cur = alias.get(k);
      if (!cur || (d.inTable && !cur.inTable)) alias.set(k, d);
    }
  };
  siteModels.forEach((s) => add(s.name, s.table ? { name: s.table, inTable: true } : { name: s.name, inTable: false }));
  tableModels.forEach((n) => add(n, { name: n, inTable: true }));
  return (q: string): Detected | null => {
    const qk = mkey(q);
    let best: [number, string, Detected] | null = null;
    for (const [k, d] of alias) {
      if (!qk.includes(k)) continue;
      // longest match wins (SC-100X2 over SC-100); same length: the spec table, then name order
      const cand: [number, string, Detected] = [k.length, d.name, d];
      if (!best || cand[0] > best[0] || (cand[0] === best[0] && (Number(d.inTable) > Number(best[2].inTable) || (d.inTable === best[2].inTable && cand[1] > best[1])))) best = cand;
    }
    return best ? best[2] : null;
  };
}

// ---- text ------------------------------------------------------------------------------------
const CJK = '[\\u3000-\\u30ff\\u3400-\\u9fff\\uff00-\\uffef]';
const CJK_SPACE = new RegExp(`\\s+(?=${CJK})|(?<=${CJK})\\s+`, 'g');
/** Text for pattern matching: NFKC, lower case, PDF hyphenation and spaces around Japanese removed. */
export const norm = (s: string) =>
  N(s).toLowerCase().replace(/([a-z])- ([a-z])/g, '$1$2').replace(CJK_SPACE, '').replace(/\s+/g, ' ').trim();

/** 'ja' when the text has kana or kanji, else 'en'. */
export const textLang = (q: string): 'en' | 'ja' => (/[぀-ヿ㐀-鿿ｦ-ﾟ]/.test(q) ? 'ja' : 'en');

// ---- tokens: English words, Japanese character pairs -------------------------------------
const STOP = new Set('the a an of on for to is what how does do can in with my and or me tell its it this that be has have much many which'.split(' '));
const JP = /[぀-ヿ一-鿿]+/g;
export function toks(s: string): string[] {
  const low = N(s).toLowerCase().replace(/([a-z])- ([a-z])/g, '$1$2');
  const out: string[] = [];
  for (const w of low.match(/[a-z]+|\d+/g) ?? []) {
    if (STOP.has(w)) continue;
    out.push(w.length > 3 && w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w);
  }
  // Japanese: character pairs within a word (split at の, は, を ... so "上の振り" does not pair "の振" with "端面の振れ")
  for (const run of (low.match(JP) ?? []).flatMap((x) => x.split(/[のはをがにでとやもへ]/))) {
    if (!run) continue;
    if (run.length < 2) out.push(run);
    else for (let i = 0; i < run.length - 1; i++) out.push(run.slice(i, i + 2));
  }
  return out;
}

// General sales / shop-floor words -> words the manuals use
const SYN: Record<string, string> = {
  bar: 'bar 棒材', rpm: 'spindle speed', fast: 'speed', spin: 'speed', max: 'max', maximum: 'max', largest: 'max', biggest: 'max',
  heavy: 'weight mass', weight: 'weight mass', kg: 'weight mass', mass: 'weight mass',
  footprint: 'floor space', floor: 'floor space', space: 'floor space',
  tall: 'height', height: 'height', overall: '',
  kva: 'power supply', power: 'power supply',
  coolant: 'coolant unit tank', tank: 'tank unit',
  stroke: 'travel axis', travel: 'travel axis', far: 'travel',
  rapid: 'rapid traverse feedrate', rapids: 'rapid traverse feedrate',
  station: 'station tool mounting position indexing turret', turret: 'turret',
  live: 'rotary tool milling', milling: 'milling rotary', driven: 'rotary tool',
  motor: 'motor drive', kw: 'motor',
  control: 'nc unit control', cnc: 'nc unit control', controller: 'nc unit control',
  nose: 'nose', bore: 'hole through spindle', through: 'hole through',
  od: 'turning diameter', diameter: 'diameter', part: 'turning', workpiece: 'turning work', long: 'length', length: 'length',
  turn: 'turning', turning: 'turning', chuck: 'chuck', swing: 'swing',
  air: 'air pressure supply 空気圧源', エア: '空気圧源 air', 空圧: '空気圧源 air',
  回転数: '回転速度', ストローク: '移動量', 重さ: '質量 重量', 重量: '質量 重量', 設置面積: '床面積', 設置スペース: '床面積 floor',
  クーラント: '切削油', 工具本数: '取付本数 割出数', 最高: '', 棒材: '棒材', 通せ: '棒材', バー: '棒材',
  モータ: '電動機 motor', モーター: '電動機 motor', 出力: '電動機 motor', 馬力: '電動機 motor',
  ステーション: '取付本数 station', 背面: 'r側 sub', サブ: 'r側 sub', テール: '心押台 テールストック tailstock',
  consumption: 'air pressure supply 空気圧源', 消費: '空気圧源 supply', slideway: 'lubrication 潤滑', lube: 'lubrication 潤滑',
  ボールねじ: '送りネジ ball screw', ボールネジ: '送りネジ ball screw', 右主軸: 'r側 r主軸 sub', 右側主軸: 'r側 r主軸 sub',
  設置寸法: '床面積 floor', 寸法: '床面積 floor', 幅: '床面積 floor', 奥行: '床面積 floor', installation: 'floor space', conveyor: 'conveyor コンベア', コンベ: 'コンベア conveyor',
};
// Words the manuals use for something else (a chuck cylinder's "stroke"): replaced, not added to
const REPLACE: [RegExp, string][] = [
  [/ストローク/gi, '移動量'], [/回転数/gi, '回転速度'], [/重さ/gi, '質量 重量'], [/設置面積/gi, '床面積'], [/クーラント/gi, '切削油'],
  [/工具本数/gi, '取付本数 割出数'], [/stroke/gi, 'travel axis'], [/バー径/g, '棒材'],
];
export function expand(q: string): string[] {
  let s = N(q);
  for (const [re, v] of REPLACE) s = s.replace(re, ` ${v} `);
  const base = toks(s);
  const low = N(s).toLowerCase();
  const extra: string[] = [];
  const words = new Set(low.match(/[a-z]+/g) ?? []);
  for (const [k, v] of Object.entries(SYN)) if (/^[a-z]+$/.test(k) ? words.has(k) || base.includes(k) : low.includes(k)) extra.push(...toks(v));
  return [...base, ...extra];
}

// ---- concepts: the specs sales asks about ---------------------------------------------------
// q:     the question names this concept (on the normalised question, machine name removed)
// qNot:  ... unless it also says this
// row:   a table row is this concept (on "group › item", normalised)
// rowNot, unit: further row conditions
// prefer: within the concept, rows matching earlier patterns rank higher
// bundle: show the sibling rows of the concept together (all axes, all variants of a length)
export interface Concept {
  id: string;
  en: string;
  ja: string;
  q: RegExp;
  qNot?: RegExp;
  row: RegExp;
  rowNot?: RegExp;
  unit?: RegExp;
  prefer?: RegExp[];
  avoid?: RegExp;
  bundle?: 'axes' | 'all';
  axes?: boolean; // the question's axis letters (X, Z2, ...) choose rows
  cross?: boolean; // answerable across machines
  // a machine configuration question, answered from the "Machine configuration" rows only.
  // strong: whenever the question says it; weak: only when no manual spec concept matches, or the question asks
  // whether the machine has it ("does it have", "standard or option", "ある？")
  config?: 'strong' | 'weak';
  fallback?: string; // the concept to try when the machine has no row of this one (a configuration or a manual concept)
  // the machine installation conditions: the NC unit's own limits (alt) are another spec. They are offered beside the
  // answer ("other rows that match"), and as choices when the machine has no row of this concept, never as the answer.
  alt?: string;
  valueCovers?: boolean; // on this concept's rows, a word the row's value says counts as covered ("lower turret: 3 axes")
  narrow?: boolean; // the voltage ("200 V") or the spindle size ("φ65") in the question picks the row's option lines
}

/** Groups read from the manuals' installation and NC chapters, not from their spec tables. */
export const CHAPTER_GROUPS = ['Installation conditions', '設置条件', 'NC specifications', 'NC装置仕様', 'Spindle–motor combinations', '主軸・モータ組み合わせ'];
export const isChapterRow = (r: { group: string }) => CHAPTER_GROUPS.includes(r.group);

const LIVE = '\\blive\\b|rotary|\\bdriven\\b|milling|回転工具|ミーリング|tool spindle|工具主軸'; // word bounded: "delivery" is not "live"
const MOTOR = 'motor|kw|\\bhp\\b|horse ?power|power|出力|モータ|モーター|馬力|電動機|キロワット';

// ---- machine configuration concepts ----------------------------------------------------------------
// Spec words: a question with one of these asks for a figure from the manual, not for the configuration.
const CFG_SPEC = 'speed|rpm|min-1|回転数|回転速度|motor|電動機|出力|\\bkw\\b|torque|トルク|travel|stroke|移動量|ストローク|rapid|早送|thrust|推力|screw|ネジ|ねじ|feed|送り|accura|精度|weight|質量|重量|diameter|径|length|長さ|power|電源|holder|ホルダ|range|範囲|angle|角度|index|割出|clamp|クランプ|\\bmm\\b';
const PRESENCE = /\b(have|has|had|with|without|equipped|available|offer(ed)?|options?|optional|standard|come with|comes with|is there|are there|any|which|does|do|can|yes|no)\b|[?？]\s*$|ある|あり|付き|付い|付け|装備|有無|標準|オプション|選べ|搭載|どの|どれ|対応|使える/;
const TRAVEL_WORDS = /travel|stroke|ストローク|移動量|how far|動き/;
const TURRETISH = 'turret|刃物台|タレット|tool spindle|工具主軸|\\bupper\\b|\\blower\\b|\\btop\\b|\\bbottom\\b|上|下';
const SIDEISH = "\\b(left|right)\\b(?![- ]?(hand )?spindle)|which side|what side|\\bside\\b|\\bwhere\\b|\\bposition(ed)?\\b|\\blocat(ed|ion)\\b|左右|右(?!側?の?主軸)|左(?!側?の?主軸)|どちら側|どっち|どちら|どこ|位置|配置";
export const CFG_CONCEPTS: Concept[] = [
  {
    id: 'cfg_total', en: 'total tool stations', ja: '工具取付本数の合計', config: 'strong', fallback: 'stations',
    q: /\btotal\b.*\b(tools?|stations?|positions?|pockets?)\b|\b(tools?|stations?|positions?)\b.*\b(in total|total|altogether|combined|all (the )?turrets|both turrets)\b|(工具|本数|ステーション).*(合計|全部で|トータル|総数)|(合計|全部で|トータル|総)(の)?(工具|本数|ステーション)/,
    row: /›\s?(total tool stations|工具取付本数の合計)/,
  },
  {
    id: 'cfg_turrets', en: 'number of turrets', ja: 'タレット数', config: 'strong',
    q: /how many (turrets?|tool units?)|number of (turrets?|tool units?)|turrets? count|count of turrets?|\bturrets?\b(?!.*\b(tools?|stations?|positions?|pockets?)\b).*\b(how many|count)\b|(タレット|刃物台)(の|は|が)?(数|個数|台数|何個|何台|いくつ|なん個|なん台)|何(個|台)の?(タレット|刃物台)/,
    qNot: /station|tool positions|ステーション|本数|割出数/,
    row: /›\s?(number of turrets \/ tool units|タレット・工具ユニットの数)$/,
  },
  {
    id: 'cfg_position', en: 'turret position', ja: 'タレットの位置', config: 'strong',
    q: new RegExp(`^(?=.*(${TURRETISH}))(?=.*(${SIDEISH}))`),
    qNot: new RegExp(`station|tool positions|mounting|ステーション|本数|位置決め|positioning|${CFG_SPEC}`),
    row: /›\s?((upper|lower) (turret|tool spindle)|(上|下)(タレット|部工具主軸))/,
  },
  {
    id: 'cfg_catcher', en: 'parts catchers', ja: 'パーツキャッチャ', config: 'strong',
    q: /parts? ?catchers?|unloader|パーツキャッチャ|ワーク排出|remnant|残材/,
    qNot: /biggest|largest|\bmax|size|weight|diameter|length|最大|径|長さ|質量|重量|サイズ|大きさ|stroke|ストローク/,
    row: /›\s?(parts catchers|パーツキャッチャ)$/,
  },
  {
    id: 'cfg_live', en: 'live tooling', ja: '回転工具', config: 'weak',
    q: new RegExp(`(${LIVE})`),
    qNot: new RegExp(`${CFG_SPEC}|station|ステーション|本数|size|サイズ|\\bmax|最高|最大`),
    row: /›\s?(live tooling|回転工具\(ミーリング\))/,
  },
  {
    id: 'cfg_y', en: 'Y axis', ja: 'Y軸', config: 'weak',
    q: /(?<![a-z0-9])y[1-3]?[- ]?(axis|軸)?(?![a-z0-9])/,
    qNot: new RegExp(`${CFG_SPEC}|\\bspec\\b|仕様`),
    row: /›\s?(y axis|y軸)$/,
  },
  {
    id: 'cfg_spindles', en: 'number of spindles', ja: '主軸数', config: 'strong',
    q: /how many spindles?(?! (speeds?|rpm|motors?|ranges?|gears?|steps?))\b|number of spindles?\b(?! (speeds?|rpm|motors?|ranges?|gears?|steps?))|spindles? count|twin[- ]spindle|\bspindles\b.*\bhow many\b|主軸(の|は|が)?(数|何個|何本|いくつ|何軸)|主軸数|スピンドル(の|は|が)?(数|何個|何本|いくつ)|スピンドル数|\b(do(es)?|is there|has|have|with|equipped|comes? with|any)\b.*\b(sub|second|2nd|opposed)[- ]?spindle|(サブ|第2|第二|背面)主軸(は|が)?(ある|あり|付|有無|搭載)|又兵衛(は|が)?(ある|あり|付|有無|搭載)/,
    qNot: new RegExp(`${CFG_SPEC}|nose|端|bore|hole|穴|chuck|チャック|\\bbar\\b|棒材`),
    row: /›\s?(number of spindles|主軸数)$/,
  },
  {
    id: 'cfg_channels', en: 'number of channels', ja: '系統数', config: 'strong',
    q: /\bchannels?\b|how many paths|number of paths|\bpaths\b|系統/,
    qNot: /油圧|hydraul|電源|power|潤滑|lubric|coolant|切削油|空気|\bair\b|simultan|同時|controlled ax|制御軸|\bnc\b|fanuc|nc装置/,
    row: /›\s?(number of channels|系統数)/,
  },
  {
    id: 'cfg_tailstock', en: 'tailstock', ja: '心押台', config: 'strong',
    q: /^(?=.*(tail ?stock|心押|テール|芯押))(?=.*(\b(have|has|had|with|without|equipped|available|offer(ed)?|options?|optional|standard|comes? with|is there|any|types?|kinds?|which|what sort)\b|[?？]\s*$|ある|あり|付き|付い|装備|有無|標準|オプション|選べ|搭載|種類|タイプ|形式|方式|どの|ノック|knock|servo|manual|手動|retract|退避))/,
    qNot: /stroke|travel|quill|taper|thrust|推力|ストローク|移動量|テーパ|心押軸|center|centre|センタ|\bmt\d|morse|diameter|径|weight|質量|speed|回転/,
    row: /›\s?(tailstock|心押台\(テールストック\)|tailstock types|テールストックの種類)$/,
  },
  {
    id: 'cfg_b', en: 'B axis / ATC', ja: 'B軸・ATC', config: 'weak',
    q: /(?<![a-z0-9])b[- ]?(axis|軸)|\batc\b|tool spindle|工具主軸|swivel(l)?ing turret|b軸/,
    qNot: new RegExp(`${CFG_SPEC}|tools|magazine|stored|pocket|マガジン|収納|旋回範囲|本数`),
    row: /›\s?(b axis \/ atc|b軸・atc)$/,
  },
  {
    id: 'cfg_x3', en: 'right-spindle X travel', ja: 'R側主軸のX軸移動', config: 'weak',
    q: /(?<![a-z0-9])x3(?![0-9])|(right|sub|r)[- ]?spindle.*\b(x[- ]?axis|in x|x travel|move in x|moves in x)|(r側|右|背面|サブ)主軸.*x(軸|方向)/,
    qNot: new RegExp(`speed|rpm|motor|電動機|rapid|早送|thrust|推力|screw|ネジ|feed|送り|accura|精度|\\bmm\\b`),
    row: /x travel \(|のx軸移動/,
  },
  {
    id: 'cfg_layout', en: 'machine layout', ja: '機械構成', config: 'strong',
    q: /\blayout\b|\bconfiguration\b|\bconfig\b|構成|レイアウト|配置/,
    qNot: /station|本数/,
    row: /›\s?(layout|構成の概要)$/,
  },
];

// The NC unit, in a question about its environment ("NC unit temperature", 「NC装置の周囲温度」)
const NCWORD = '\\bnc\\b|\\bcnc\\b|nc unit|control(ler)? (unit|cabinet|box)|nc装置|制御装置|コントローラ|ＮＣ';
const NC_GROUP = /^(nc specifications|nc装置仕様) ?›/;
const INSTALL_GROUP = /^(installation conditions|設置条件) ?›/;

// From the manuals' installation and NC chapters (groups "Installation conditions", "NC specifications",
// "Spindle–motor combinations"). They come first: their wording is more specific than the spec table concepts below.
const CHAPTER_CONCEPTS: Concept[] = [
  {
    id: 'comb', en: 'spindle–motor combination', ja: '主軸・モータ組み合わせ', narrow: true, fallback: 'spin_motor',
    q: /combination|組み?合わ?せ|組合せ|主軸径.{0,6}(モータ|モーター|電動機)|spindle (diameter|size|bore).{0,12}motor|motor.{0,12}spindle (diameter|size)/,
    row: /spindle[–-]motor combinations|主軸・モータ組み合わせ/,
  },
  {
    id: 'nc_env', en: 'NC unit environment', ja: 'NC装置の環境条件',
    q: new RegExp(`^(?=.*(${NCWORD}))(?=.*(temperat|温度|humid|湿度|vibrat|振動|environment|環境|enclosure|箱体|dust|防塵))`),
    row: /environmental requirements|環境条件|enclosure|箱体/, rowNot: INSTALL_GROUP,
  },
  {
    id: 'nc_simul', en: 'simultaneously controlled axes', ja: '同時制御軸数', valueCovers: true,
    q: /simultaneous(ly)?[- ]?(controlled |control )?(ax[ie]s)?|同時制御|同時.{0,3}軸/,
    row: /simultaneously controlled axes|同時制御軸数/,
  },
  {
    id: 'nc_axes', en: 'controlled axes', ja: '制御軸数', valueCovers: true,
    q: /((how many|number of|no\.? of) )?(controlled|control|cnc|nc) ax[ie]s|(how many|number of) ax[ie]s|付加制御軸|制御軸(数)?|(?<!主)軸数/,
    qNot: /simultan|同時/,
    row: /› ?(controlled axes|制御軸|付加制御軸)$/, prefer: [/› ?(controlled axes|制御軸)$/],
  },
  {
    id: 'nc_cmd', en: 'least command increment', ja: '最小移動単位',
    q: /(least|min(imum)?|smallest) command (increment|unit)|command increment|最小移動単位|移動単位|最小指令単位/,
    row: /least command increment|最小移動単位/,
  },
  {
    id: 'nc_incr', en: 'least input increment', ja: '最小設定単位',
    q: /(least|min(imum)?|smallest) (input |setting )?(increment|resolution)|input increment|最小設定単位|設定単位|分解能/,
    row: /least input increment|最小設定単位/,
  },
  {
    id: 'nc_progn', en: 'registerable programs', ja: '登録プログラム個数',
    q: /registr?(er)?able programs?|number of programs|how many programs|programs? (can|could) (it|i|we|you)? ?(store|save|register|hold)|登録(プログラム)?(個数|本数|数)|プログラム(の)?(登録)?(個数|本数|数)|登録本数|登録数/,
    row: /registr?(er)?able programs|登録プログラム個数/,
  },
  {
    id: 'nc_prog', en: 'program storage capacity', ja: 'プログラム記憶容量',
    q: /program (storage|memory|capacity|size)|part program|\bmemory\b|storage capacity|tape length|プログラム(記憶)?容量|記憶容量|メモリ|テープ長/,
    row: /program storage|プログラム記憶容量/,
  },
  {
    id: 'nc_display', en: 'NC display and operation panel', ja: 'NCの表示部・操作パネル',
    q: /\bdisplay\b|\bscreen\b|\bmonitor\b|\blcd\b|touch ?(panel|screen)|\bhmi\b|keyboard|operation panel|operator panel|表示器|表示部|画面|モニタ|液晶|タッチパネル|操作パネル|操作盤|キーボード/,
    row: /display|表示部|\bhmi\b|操作パネル|operation panel|keyboard|操作部/, rowNot: INSTALL_GROUP,
    prefer: [/display|表示部/, /\bhmi\b/],
  },
  {
    id: 'nc_io', en: 'I/O interface', ja: '入出力インタフェース',
    q: /interface|ethernet|\busb\b|memory card|cf card|\blan\b|rs-?232|\bi\/o\b|入出力|インタ[ー]?フェ[ー]?ス|イーサネット|メモリカード/,
    row: /i\/o interface|入出力インタフェース/,
  },
  {
    id: 'nc_enc', en: 'position encoder', ja: '位置検出器',
    q: /encoder|位置検出器|エンコーダ/, row: /position encoder|位置検出器/,
  },
  {
    id: 'air_quality', en: 'recommended compressed air quality', ja: '推奨エアの品質', bundle: 'all',
    q: /air quality|quality of (the )?(compressed |shop )?air|compressed air (quality|class)|dew ?point|露点|particles?|粒子|oil (content|concentration)|油分|(エア|空気)(の)?(品質|質|清浄度)|清浄度|iso ?8573|dry air|乾燥/,
    row: /recommended compressed air|推奨エア/,
  },
  {
    id: 'air_flow', en: 'compressor flow volume', ja: 'コンプレッサの必要流量',
    q: /(\bair\b|compressor|コンプレッサ|エア|空気).{0,20}(flow|volume|l\/min|流量)|(flow|流量).{0,20}(\bair\b|compressor|コンプレッサ|エア)|必要流量|compressor (capacity|size|output)|コンプレッサ(の)?(容量|能力|サイズ|吐出)/,
    row: /required flow volume|必要流量/,
  },
  {
    id: 'air_comp', en: 'compressor pressure', ja: 'コンプレッサの必要エア圧力', fallback: 'air',
    q: /compressor|コンプレッサ/, row: /compressor: required air pressure|コンプレッサ: ?必要エア圧力/,
  },
  {
    id: 'air_shop', en: 'shop air pressure at the machine connection', ja: '工場エア供給圧力（機械接続口）', fallback: 'air',
    q: /shop air|factory air|plant air|元圧|工場エア|供給圧|(supply|line|inlet) pressure|at (the )?(machine )?connection|接続口/,
    row: /shop air supply pressure|工場エア供給圧力/,
  },
  {
    id: 'temp_var', en: 'ambient temperature variation', ja: '周囲温度の変化', alt: 'nc_env',
    q: /(temperature|温度).{0,15}(change|variation|fluctuat|swing|変化|変動)|(change|variation|変化|変動).{0,15}(temperature|温度)|air[- ]?condition(ing|er)?|\baircon\b|空調|エアコン/,
    row: /temperature variation|温度の変化幅|air conditioning|空調/, rowNot: NC_GROUP,
    prefer: [/desired|変化幅/],
  },
  {
    id: 'ambient', en: 'ambient temperature (installation site)', ja: '周囲温度（設置場所）', alt: 'nc_env',
    q: /ambient|temperature|周囲温度|使用温度|温度|気温|°c|℃/, qNot: /coolant|切削油|クーラント|\boil\b|油温|spindle|主軸|hydraul|油圧/,
    row: /ambient temperature|周囲温度/, rowNot: /nc specifications|nc装置仕様|variation|変化|daily|一日/,
  },
  {
    id: 'humidity', en: 'humidity (installation site)', ja: '湿度（設置場所）', alt: 'nc_env',
    q: /humid|湿度/, row: /humidity|湿度/, rowNot: NC_GROUP,
  },
  {
    id: 'floor_vib', en: 'floor vibration', ja: '床振動', alt: 'nc_env',
    q: /(floor|ground|site|installation|foundation|設置|床|地盤|基礎).{0,25}(vibration|振動)|(vibration|振動).{0,25}(floor|ground|site|installation|limit|allow|permiss|床|設置|許容)/,
    row: /floor vibration|床振動/,
  },
  {
    id: 'soil', en: 'soil bearing capacity', ja: '地耐力',
    q: /\bsoil\b|bearing capacity|地耐力|foundation|基礎|floor (load|bearing|strength)|床(の)?(強度|耐荷重)/,
    row: /soil bearing|地耐力/,
  },
  {
    id: 'icu', en: 'short-circuit breaking capacity', ja: '定格遮断容量', narrow: true,
    q: /short[- ]?circuit|breaking capacity|遮断容量|\bicu\b|\bics\b|interrupt(ing)? capacity/,
    row: /short-circuit breaking|定格遮断容量/,
  },
  {
    id: 'breaker', en: 'breaker rated current', ja: 'ブレーカ定格電流', narrow: true,
    q: /breaker|ブレーカ|\bnfb\b|\bmccb\b/, row: /breaker rated current|ブレーカ定格電流/,
  },
  {
    id: 'fuse', en: 'fuse capacity', ja: 'ヒューズ容量', q: /\bfuses?\b|ヒューズ/, row: /fuse|ヒューズ/,
  },
  {
    id: 'cable', en: 'power supply cable size', ja: '電源線の太さ', narrow: true,
    q: /cable|\bwires?\b|wiring|電線|電源線|ケーブル|配線|断面積|cross[- ]section|\bsq\b|mm2|mm²|\bawg\b|線の太さ|線径/,
    qNot: /ground|earth|接地|アース/,
    row: /power supply cable|電源線/,
  },
  {
    id: 'ground', en: 'grounding', ja: '接地',
    q: /\bground(ing)?\b|\bearth(ing)?\b|接地|アース/, row: /grounding|接地|アース/,
  },
  {
    id: 'transformer', en: 'power supply with the optional transformer', ja: 'オプション電源トランス使用時の電源',
    q: /transformers?( (voltages?|power( supply)?|supply|input))?|(voltages?|power supply|supply|power) (with|via|using|for|on) (the |an )?(optional )?transformer|トランス/,
    row: /transformer|トランス/, rowNot: /breaker|ブレーカ|cable|電線/,
  },
  {
    id: 'fluct', en: 'permissible voltage fluctuation', ja: '電圧の変動幅',
    q: /(voltage|電圧|電源|power|supply).{0,15}(fluctuat|変動|variation|tolerance)|(fluctuat|変動).{0,15}(voltage|電圧|電源)|電圧変動/,
    row: /voltage fluctuation|電圧の変動/,
  },
  {
    id: 'current', en: 'required current', ja: '所要電流容量', narrow: true,
    q: /\bcurrent\b|\bamps?\b|amperes?|amperage|電流|アンペア/, qNot: /breaker|ブレーカ|short[- ]?circuit|遮断|\bfuse|ヒューズ|24 ?v ?dc|dc ?24/,
    row: /required current|所要電流/,
  },
  {
    id: 'voltage', en: 'power supply voltage', ja: '電源電圧',
    q: /voltage|電圧|\bvolts?\b|\bvac\b|3[- ]?phase|three[- ]phase|三相|3相/, qNot: /light|照明|lamp|ランプ/,
    row: /power supply|電源|voltage|電圧/, unit: /(^|[^a-z])v(ac)?([^a-z]|$)|vac|ac ?\d{3}/i,
    rowNot: /cable|電線|断面積|current|電流|nc specifications|nc装置仕様|control unit|light|照明|lamp|fluctuat|変動|transformer|トランス/,
    prefer: [/\(standard\)|\(標準\)/],
  },
];

/** Concepts answered from the installation and NC chapters; nc_* and nc: the NC unit. */
export const CHAPTER_CONCEPT_IDS = new Set([...CHAPTER_CONCEPTS.map((c) => c.id), 'nc']);
export const isNcConcept = (id: string | undefined) => !!id && (id === 'nc' || id.startsWith('nc_'));

export const MANUAL_CONCEPTS: Concept[] = [
  ...CHAPTER_CONCEPTS,
  {
    id: 'b_range', en: 'B-axis range', ja: 'B軸の旋回範囲',
    q: /\bb\d?[- ]?(axis|軸)?\s*(range|tilt|swivel|angle|index|rotation)|(tilt|swivel|milling head angle)|b\d?軸.*(角度|範囲|旋回)|旋回(角度|範囲)/,
    row: /(\bb\d?\b|b\d?-?axis|b\d?軸|turret rotation)/, unit: /°|deg/,
    rowNot: /feed|送り|increment|単位|speed|速度|clamp|クランプ|c-axis|c軸/,
    prefer: [/index angle|移動量|rotational angle|axis travel/],
  },
  {
    id: 'live_motor', en: 'rotary tool motor', ja: '回転工具電動機',
    q: new RegExp(`(${LIVE}).*(${MOTOR})|(${MOTOR}).*(${LIVE})`),
    row: /rotary tool (drive )?motor|回転工具(用)?電動機|milling (spindle )?(drive )?motor|tool spindle (drive )?motor|工具主軸電動機/,
  },
  {
    id: 'live_speed', en: 'rotary tool speed', ja: '回転工具の回転速度',
    q: new RegExp(`(${LIVE})`),
    qNot: /motor|モータ|電動機|出力|torque|トルク|station|ステーション|本数/,
    row: /(rotary tool|milling|回転工具|tool spindle|工具主軸|ミーリング).*(speed|回転速度|回転数)/,
    rowNot: /motor|電動機|torque|トルク|number of/, prefer: [/rotary|回転工具|milling|ミーリング/],
  },
  {
    id: 'spin_motor', en: 'spindle motor', ja: '主軸電動機',
    q: new RegExp(`(spindle|主軸|main).*(${MOTOR})|(${MOTOR}).*(spindle|主軸)|main motor|\\bmotor\\b|モータ|モーター|電動機|\\bkw\\b|\\bhp\\b|horse ?power|馬力|出力`),
    qNot: /kva|電源|power (supply|requirement)|hydraul|油圧|coolant|クーラント|切削油|turret|刃物台|axis|[xyzbc]\d?(\/[xyzbc]?\d)*軸|atc|magazine/,
    row: /spindle (drive )?motor|主軸電動機|主軸モータ|spindle motor/,
    rowNot: /tool spindle|工具主軸|rotary|回転工具|milling|ミーリング/,
  },
  {
    id: 'turn_len', en: 'max. turning length', ja: '最大加工長さ',
    q: /turning length|max(imum)?\.? (part |work(piece)? )?length|最大加工長|加工長|how long|long a (part|workpiece|shaft)|part length|workpiece length|長さ/,
    row: /turning length|最大加工長/, bundle: 'all', cross: true,
  },
  {
    id: 'turn_dia', en: 'max. turning diameter', ja: '最大加工径',
    q: /turning dia|max(imum)?\.? (turning |part |work(piece)? )?dia|\bod\b|最大加工径|加工径|how big a (part|workpiece)|largest (od|part|diameter)|part diameter|diameter/,
    qNot: /bar|棒材|バー|chuck|チャック|hole|bore|穴|swing|振り/,
    row: /turning diameter|最大加工径/, rowNot: /standard|標準/, cross: true,
  },
  {
    id: 'bar', en: 'bar capacity', ja: '棒材作業能力',
    q: /\bbar\b|bar (size|capacity|dia)|棒材|バー(?!ジョン)|通る|通せ|素材径/,
    qNot: /boring|ボーリング|feeder|フィーダ/,
    row: /bar capacity|bar size|max\.? bar|棒材作業能力|棒材/, rowNot: /boring|ボーリング|feeder|フィーダ/, cross: true,
  },
  {
    id: 'tailstock', en: 'tailstock', ja: '心押台',
    q: /tail ?stock|tail\b|心押|テール|芯押/,
    row: /tail ?stock|心押|テールストック|芯押/,
  },
  {
    id: 'thrust', en: 'thrust force', ja: '推力',
    q: /thrust|推力/, row: /thrust|推力/, axes: true,
  },
  {
    id: 'chuck', en: 'chuck size', ja: 'チャックサイズ',
    q: /chuck|チャック/, qNot: /pressure|圧|cylinder|シリンダ|stroke|ストローク|thrust|推力|force|clamp/,
    row: /chuck size|チャックサイズ|チャック径|chuck dia/,
  },
  {
    id: 'spin_nose', en: 'spindle nose', ja: '主軸端形状',
    q: /\bnose\b|主軸端|spindle end|a2-\d|a1-\d/, row: /spindle nose|主軸端形状|主軸端/,
  },
  {
    id: 'spin_hole', en: 'hole through spindle', ja: '主軸貫通穴径',
    q: /spindle (through )?bore|through[- ]?hole|thru[- ]?hole|hole through|貫通|穴径|spindle hole|\bbore\b/, qNot: /boring|ボーリング/,
    row: /hole through|through hole|貫通穴|spindle bore/, prefer: [/hole through spindle|主軸貫通穴/],
  },
  {
    id: 'coolant', en: 'coolant tank', ja: '切削油タンク',
    q: /coolant|クーラント|切削油|cutting (fluid|oil)/, qNot: /motor|pump|電動機|ポンプ|吐出|flow|delivery/,
    row: /coolant|切削油/, rowNot: /motor|電動機|pump|ポンプ|吐出|delivery|discharge|flush|切粉|chip/,
    prefer: [/tank|タンク|容量|capacity|unit/],
  },
  {
    id: 'hydraulic', en: 'hydraulic tank', ja: '油圧タンク',
    q: /hydraul|油圧/, row: /hydraul|油圧/, rowNot: /motor|電動機/, prefer: [/tank|タンク|容量|unit$|ユニット$/],
  },
  {
    id: 'air', en: 'air supply', ja: '空気圧源',
    q: /\bair\b|エア|空気|空圧|pneumatic/, qNot: /oil[- ]?air|オイルエア|air ?blow|エアブロー/,
    // the spec table's air supply row first; the installation chapter's shop air, compressor and regulator pressures after it
    row: /air pres|air supply|air source|空気圧源|空気|エア|regulator|レギュレータ|compressor|コンプレッサ/,
    rowNot: /oil-?air|オイルエア潤滑油吐出|flow volume|必要流量|recommended compressed|推奨エア/,
    prefer: [/air pressure supply|空気圧源/, /shop air|工場エア/, /compressor|コンプレッサ/], avoid: /optional units|オプション機器/,
  },
  {
    id: 'rapid', en: 'rapid traverse', ja: '早送り速度',
    q: /rapid|早送り|ラピッド|traverse rate/, row: /rapid|早送り/, rowNot: /tail ?stock|心押|テールストック|index|割出/, bundle: 'axes', axes: true,
  },
  {
    id: 'travel', en: 'axis travel', ja: '軸移動量',
    q: /travel|stroke|ストローク|移動量|how far|動き|(?<![a-z0-9])[xyzb]\d?[- ]?(axis|軸)/,
    qNot: /quill|心押軸/,
    row: /axis travel|slide travel|移動量|travel|axis feed|stroke|ストローク|(^|› )[xyzb]\d?-axis$/,
    rowNot: /rapid|早送り|tail ?stock|心押|テールストック|chuck|チャック|quill|芯押し軸|cylinder|シリンダ|least|最小|feedrate|送り速度/,
    bundle: 'axes', axes: true,
  },
  {
    id: 'spin_speed', en: 'spindle speed', ja: '主軸回転速度',
    q: /rpm|spindle speed|回転数|回転速度|最高回転|主軸回転|max(imum)? speed|how fast|\bspin\b|spinning|min-1|min⁻¹/,
    row: /spindle speed|主軸回転速度|回転速度|speed range/,
    rowNot: /rotary|回転工具|milling|ミーリング|tool spindle|工具主軸|tail ?stock|心押|テール|center|センタ|c-axis|c軸|b1|rapid|早送り|feed|送り|number of|変速/,
  },
  {
    id: 'weight', en: 'machine weight', ja: '機械質量',
    q: /weigh|heavy|\bmass\b|重さ|重量|質量|何キロ|何kg|キロ|\bkg\b|\blbs?\b|\btons?\b/,
    row: /weight|\bmass\b|質量|重量/, rowNot: /workpiece|ワーク|tool|工具|chuck|チャック|load|積載|turret|刃物台|allowable|許容/,
    prefer: [/total|総質量|総重量|gross|正味|net|incl|含む/, /machine|機械/], avoid: /lift|吊り上げ/,
  },
  {
    id: 'floor', en: 'floor space', ja: '床面積',
    q: /footprint|floor|space|installation (size|dimension)|設置スペース|設置面積|床面積|大きさ|size of the machine|machine size|dimensions|how big is the machine|占有|寸法|面積|width|depth|幅|奥行/,
    row: /floor space|床面積|footprint|installation space|maintenance space|メンテナンス|floor/,
    prefer: [/floor|床面積|footprint/], avoid: /maintenance|メンテナンス/,
  },
  {
    id: 'height', en: 'machine height', ja: '機械の高さ',
    q: /height|\btall\b|高さ/, qNot: /center|centre|spindle|主軸|中心/,
    row: /height|高さ/, rowNot: /spindle|主軸|center|centre|chuck|floor|床|中心|tool|工具/,
  },
  {
    id: 'swing', en: 'swing', ja: '振り', q: /swing|振り/, row: /swing|振り/, rowNot: /tool swing|工具旋回|turret/, prefer: [/over bed|ベッド上/],
  },
  {
    id: 'power', en: 'power supply', ja: '電源', q: /kva|power|electric|電源|所要動力|電力|電気/, qNot: /air|エア|空気/,
    row: /電源|power supply|power require|所要動力源?|所要電力/,
    // the voltage, cable, transformer and fluctuation rows of the installation chapter and the NC unit's 24 V supply are other specs
    rowNot: /空気|air|油圧|hydraul|cable|電線|断面積|transformer|トランス|fluctuat|変動|\(standard\)|\(標準\)|nc specifications|nc装置仕様|control unit/,
    // the spec table's row first; the installation chapter's kVA per spindle motor combination after it
    prefer: [/power supply|電源/], avoid: /installation conditions|設置条件/,
  },
  {
    id: 'stations', en: 'number of tool stations', ja: '工具取付本数',
    q: /station|ステーション|工具本数|取付本数|取り付け本数|本数|tool positions|how many tools|割出数|number of tools|tool count/,
    row: /tool stations|tool mounting po|mounting positions|indexing positions|取付本数|取り付け本数|割出数|number of tools|ステーション/,
    prefer: [/取付本数|取り付け本数|tool stations|mounting/], avoid: /回転工具|rotary|live|milling/,
  },
  {
    id: 'nc', en: 'NC unit', ja: 'NC装置', q: /\bnc\b|\bcnc\b|control|fanuc|制御装置|nc装置|コントローラ/,
    // the spec table's NC unit row, or the NC specifications' "System" / 「装置名」 (the model)
    row: /nc unit|制御装置|control unit|control device|(^|› ?)nc装置$|\bcnc\b|^nc specifications › system$|^nc装置仕様 ?› ?装置名$/,
    rowNot: /weight|mass|質量|重量|含む|incl|power supply|電源|environment|環境/, // "Weight (including NC unit)" is a weight
  },
  {
    id: 'sub', en: 'sub spindle', ja: 'サブ主軸', q: /sub ?spindle|r-?spindle|背面主軸|右側?の?主軸|サブ|又兵衛|mata|第2主軸|second spindle/,
    row: /r-?spindle|r-side spindle|sub spindle|r側主軸|r主軸|rサブ|又兵衛|mata/, prefer: [/spindle speed|回転速度/],
  },
];
export const CONCEPTS: Concept[] = [...CFG_CONCEPTS, ...MANUAL_CONCEPTS];

// ---- coverage: the answer gate ----------------------------------------------------------------
// A row is shown as THE answer only when it covers every distinctive word of the question: the words left
// once the machine name, question words and generic words ("max", "what is") are removed. "Coolant pump
// capacity" needs a row that says coolant AND pump; "下刃物台の工具本数" needs a lower-turret row. Words the
// question's concept stands for ("rpm" on a spindle speed row) count as covered on that concept's rows.
// A question no row covers gets "not sure" with choices, never a nearby row dressed up as the answer.

/** Japanese spelling variants folded together: 割出し/割り出し/割出, 取り付け/取付け/取付, 早送り/早送, ねじ/ネジ, コンベヤ/コンベア. */
export const fold = (s: string) =>
  s
    .replace(/取り?付け?/g, '取付')
    .replace(/割り?出し?/g, '割出')
    .replace(/送り/g, '送')
    .replace(/押し/g, '押')
    .replace(/ねじ/g, 'ネジ') // ボールねじ / 送りネジ
    .replace(/コンベヤ/g, 'コンベア')
    .replace(/(?<=[㐀-鿿])[りしけえちきつ](?=[㐀-鿿])/g, '')
    .replace(/(?<=[ァ-ヶ])ー(?![ァ-ヶー])/g, ''); // モーター/モータ
/** Text for coverage: norm, PDF hyphenation joined, Japanese variants folded. */
export const cnorm = (s: string) => fold(norm(s).replace(/([a-z])-\s+([a-z])/g, '$1$2'));
const stem = (w: string) => (w.length > 3 && w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w);

// Question words, fillers and verbs: never a spec
const QSTOP = new Set(
  ('the a an of on for to is are was were be been being am what whats which who how does do did can could would will should may might must ' +
    'in into with without my our your you we us me i it its this that these those there their them they and or but if so than then as at by from ' +
    'about up out over under per vs versus via any all some each every like just also only please thanks thank hi hello hey ok okay quick question ' +
    'tell give show find need needs know want get got let lets say said see check look looking mean means call called name named ' +
    'has have had having use uses used using take takes fit fits handle handles hold holds go goes run runs make makes come comes put ' +
    'much many lot lots really roughly around approx approximately exactly about new current listed list kind sort ' +
    'not no yes isn doesn don t s re ve ll d m compare comparison comparing difference differ vs versus or either whether').split(' '),
);
// Generic words: they say "the main figure" and are covered by any row of the right spec
const QGENERIC = new Set(
  ('max maximum min minimum largest biggest big bigger large smallest small smaller most least highest high lowest top full ' +
    'size spec specs specification specifications value values figure figures data info information detail details rating rated nominal ' +
    'overall total standard type types model models machine machines lathe lathes unit units axis axes range level amount ' +
    'requirement requirements required require supply source sources capacity capacities possible available allowable ' +
    'mm cm m in inch inches ft l liter liters litre litres gal gallon gallons kg lb lbs ton tons kw hp kva rpm min sec mpa deg degree degrees pcs hz ' +
    'bed dia diameter main mounting option optional ' +
    // units and requirement words of the installation conditions ("200 V", "limit", "recommended")
    'v vac volt volts amp amps ampere amperes kpa g limit limits permissible recommended condition conditions').split(' '),
);
// Soft words: not required, but a row that has them ranks higher ("coolant pump capacity" = the pump's delivery)
const QSOFT: Record<string, string> = {
  capacity: 'capacity delivery 容量 吐出 tank タンク', size: 'size capacity', total: 'total 総', max: 'max 最大 最高',
  dia: 'diameter dia 径 φ', diameter: 'diameter dia 径 φ', // a size word: "swing diameter" is the swing, "bar diameter" the bar size
  option: 'option op オプション', optional: 'option op オプション',
};

// Sales words -> words a row may use for them (English rows, Japanese rows and the other-language labels)
const SYNW: Record<string, string> = {
  speed: 'speed rpm 回転速度 回転数 velocity', rpm: 'speed rpm 回転速度 回転数', fast: 'speed 速度', spin: 'speed 回転', revolution: 'speed 回転',
  weight: 'weight mass 質量 重量', weigh: 'weight mass 質量 重量', heavy: 'weight mass 質量 重量', mass: 'weight mass 質量 重量',
  height: 'height 高さ', tall: 'height 高さ', hight: 'height 高さ',
  footprint: 'floor space footprint 床面積 dimension', floor: 'floor footprint 床面積', space: 'space floor 床面積 スペース', dimension: 'dimension floor space 床面積 寸法', area: 'floor 床面積 area',
  stroke: 'travel stroke 移動量 ストローク', travel: 'travel stroke 移動量 ストローク', far: 'travel 移動量', move: 'travel 移動量',
  rapid: 'rapid traverse 早送', traverse: 'traverse rapid 早送 feedrate', feed: 'feed 送', feedrate: 'feedrate feed 送',
  bore: 'bore hole 穴 穴径 貫通穴 内径', hole: 'hole bore 穴 穴径 貫通穴 内径', through: 'through 貫通', thru: 'through 貫通',
  dia: 'diameter dia 径 φ', diameter: 'diameter dia 径 φ', od: 'diameter turning 加工径', width: 'width 幅 floor', depth: 'depth 奥行 floor',
  tool: 'tool 工具 ツール バイト', tooling: 'tool 工具 ツール', turret: 'turret 刃物台 タレット', station: 'station position 本数 割出数 stored',
  position: 'position station 本数 割出数', pocket: 'pocket position station stored 本数', index: 'index 割出', indexing: 'index 割出',
  time: 'time 時間', accuracy: 'accuracy 精度', precision: 'accuracy 精度', repeatability: 'repeatab 繰り返し 繰返',
  pump: 'pump ポンプ', delivery: 'delivery 吐出 discharge flow', flow: 'flow delivery 吐出', discharge: 'discharge delivery 吐出',
  coolant: 'coolant 切削油 クーラント', hydraulic: 'hydraul 油圧', lubrication: 'lubricat 潤滑', lube: 'lubricat 潤滑', lubricant: 'lubricat 潤滑',
  oil: 'oil 油', tank: 'tank タンク', air: 'air 空気 エア', pneumatic: 'air 空気',
  power: 'power 電源 動力 電力 kva', electric: 'power 電源 electric', electrical: 'power 電源', voltage: 'voltage 電圧',
  motor: 'motor 電動機 モータ', output: 'motor output 電動機 出力', horsepower: 'motor 電動機',
  spindle: 'spindle 主軸', nose: 'nose 端', chuck: 'chuck チャック', bar: 'bar 棒材', collet: 'collet コレット',
  turning: 'turning 加工', turn: 'turning 加工', machining: 'turning machining 加工', length: 'length 長さ 長', long: 'length 長さ',
  swing: 'swing 振り 振径', tailstock: 'tailstock tail 心押 テールストック', tail: 'tailstock tail 心押 テール', quill: 'quill 心押軸',
  thrust: 'thrust 推力', force: 'force thrust 推力 力', shank: 'shank シャンク', square: 'square 角', round: 'round 丸',
  live: 'rotary milling 回転工具 live', rotary: 'rotary 回転工具 milling', driven: 'rotary 回転工具 milling', milling: 'milling rotary 回転工具 ミーリング',
  nc: 'nc control 制御', cnc: 'nc control 制御', control: 'control nc 制御', controller: 'control nc 制御', fanuc: 'fanuc nc control 制御',
  torque: 'torque トルク', clamp: 'clamp クランプ', pressure: 'pressure 圧', angle: 'angle 角度', tilt: 'angle 角度 旋回', swivel: 'angle 旋回', rotation: 'rotation 旋回 回転',
  distance: 'distance 距離 間', between: 'between 間', center: 'center centre センタ 中心', centre: 'center centre センタ 中心',
  light: 'light lamp 照', lamp: 'lamp light 照', noise: 'noise sound 騒音', sound: 'sound noise 騒音',
  chip: 'chip 切粉 切屑', conveyor: 'conveyor コンベア', cylinder: 'cylinder シリンダ', jaw: 'jaw 爪', draw: 'draw ドロー', tube: 'tube チューブ チュウブ',
  bearing: 'bearing 軸受', front: 'front 前', rear: 'rear 後', side: 'side 側', left: 'left l側', right: 'right r側',
  number: 'number no 本数 数', count: 'number no 本数 数', stored: 'stored 収納', change: 'change exchange 交換', exchange: 'exchange change 交換',
  increment: 'increment 単位', command: 'command 指令', mechanism: 'mechanism 機構', method: 'method 方式 機構',
  maintenance: 'maintenance メンテナンス', gap: 'gap 間', clearance: 'clearance 干渉 クリアランス', interference: 'interference clearance 干渉',
  workpiece: 'workpiece work ワーク', work: 'work ワーク', part: 'workpiece work turning ワーク',
  // an air "consumption" is the air supply the manuals list (NL/min); a slideway lube is the lubrication unit
  consumption: 'consumption 消費 supply 空気圧源 requirement', consume: 'consumption 消費 supply 空気圧源', slideway: 'slideway 摺動 lubricat 潤滑',
  // the installation and NC chapters
  compressor: 'compressor コンプレッサ', shop: 'shop 工場', factory: 'shop 工場', regulator: 'regulator レギュレータ', connection: 'connection 接続',
  resistance: 'resistance 抵抗', earth: 'earth ground grounding 接地 アース', ground: 'ground earth grounding 接地 アース', grounding: 'ground earth grounding 接地 アース',
  cable: 'cable 電線 電源線 ケーブル', wire: 'cable wire 電線 電源線', wiring: 'cable 電線 電源線', breaker: 'breaker ブレーカ', fuse: 'fuse ヒューズ',
  humidity: 'humidity 湿度', temperature: 'temperature 温度', ambient: 'ambient 周囲', vibration: 'vibration 振動', soil: 'soil 地耐力', foundation: 'foundation 基礎 地耐力',
  current: 'current 電流', amperage: 'current 電流', transformer: 'transformer トランス', fluctuation: 'fluctuation 変動', dew: 'dew 露点', particle: 'particle 粒子',
  display: 'display 表示 画面 hmi screen', screen: 'display screen 表示 画面', monitor: 'display 表示 画面', keyboard: 'keyboard 操作部 キーボード',
  program: 'program プログラム', memory: 'memory storage 記憶', storage: 'storage 記憶', interface: 'interface インタフェース 入出力', ethernet: 'ethernet interface 入出力', usb: 'usb interface 入出力',
  encoder: 'encoder 検出器', controlled: 'controlled 制御', simultaneous: 'simultaneous 同時', simultaneously: 'simultaneous 同時', combination: 'combination 組み合わせ 組合せ',
  installation: 'installation 設置 floor 床面積 footprint', screw: 'screw ネジ 送ネジ', ball: 'ball ボール 送ネジ', lock: 'lock ロック', brake: 'brake braking 制動', braking: 'brake braking 制動',
};
// Japanese words -> what a row (Japanese, or English for an English-only manual) may call them
const JA_DICT: Record<string, string> = {
  工具: 'tool 工具 ツール バイト', 本数: 'number no stations positions stored pcs 本数 割出数', 刃物台: 'turret 刃物台 タレット', タレット: 'turret 刃物台 タレット',
  主軸: 'spindle 主軸', 回転速度: 'speed 回転速度', 回転数: 'speed 回転速度 回転数', 回転: 'speed rotation 回転', 割出: 'index 割出', 精度: 'accuracy 精度',
  時間: 'time 時間', 移動量: 'travel 移動量', ストローク: 'travel stroke 移動量', 早送: 'rapid 早送', 送速度: 'feed 送', 速度: 'speed rate 速度',
  切削油: 'coolant 切削油', クーラント: 'coolant 切削油 クーラント', ポンプ: 'pump ポンプ', 吐出量: 'delivery 吐出', 吐出: 'delivery 吐出', タンク: 'tank タンク',
  油圧: 'hydraul 油圧', 潤滑: 'lubricat 潤滑', 空気: 'air 空気', エア: 'air 空気 エア', 空圧: 'air 空気', 電源: 'power 電源', 電力: 'power 電源',
  電動機: 'motor 電動機', モータ: 'motor 電動機 モータ', 出力: 'motor output 電動機 出力', 質量: 'weight mass 質量 重量', 重量: 'weight mass 質量 重量', 重さ: 'weight mass 質量 重量',
  高さ: 'height 高さ', 床面積: 'floor 床面積', 設置面積: 'floor 床面積', 面積: 'floor 面積', 設置スペース: 'floor space 床面積', スペース: 'space スペース',
  振り: 'swing 振り 振径', 振り径: 'swing 振り 振径', 径: 'diameter dia 径 φ', 直径: 'diameter dia 径 直径', 長さ: 'length 長さ', 加工: 'turning 加工', 加工径: 'turning diameter 加工径',
  加工長さ: 'turning length 加工長', 棒材: 'bar 棒材', バー: 'bar 棒材', チャック: 'chuck チャック', 貫通穴: 'through hole 貫通', 貫通: 'through 貫通', 穴: 'hole bore 穴',
  主軸端: 'nose 主軸端', 端面: 'face 端面', 心押: 'tailstock 心押', 心押台: 'tailstock 心押', テール: 'tailstock テール 心押', シャンク: 'shank シャンク', 角バイト: 'square 角バイト',
  回転工具: 'rotary milling 回転工具', ミーリング: 'milling rotary ミーリング 回転工具', 工具主軸: 'tool spindle 工具主軸', 推力: 'thrust 推力', トルク: 'torque トルク',
  制御装置: 'nc control 制御装置', nc装置: 'nc control 制御装置 nc', 制御: 'control nc 制御', 旋回: 'rotation swivel angle 旋回', 角度: 'angle 角度', 範囲: 'range 範囲',
  距離: 'distance 距離', 間: 'between distance 間', 中心: 'center 中心', センタ: 'center センタ', 照度: 'illumin 照度', 騒音: 'noise sound 騒音', 切粉: 'chip 切粉',
  機構: 'mechanism 機構', 方式: 'method system 方式', 単位: 'increment unit 単位', 指令: 'command 指令', 繰返: 'repeat 繰返 繰り返し', 繰り返し: 'repeat 繰返 繰り返し',
  収納: 'stored 収納', 制動: 'brake braking 制動', 結合: 'connecting 結合', 交換: 'change exchange 交換', 圧力: 'pressure 圧力', ワーク: 'workpiece work ワーク', 爪: 'jaw 爪', シリンダ: 'cylinder シリンダ', 軸受: 'bearing 軸受',
  ロック: 'lock ロック', クランプ: 'clamp クランプ', ブレーキ: 'brake braking 制動 ブレーキ',
  // ボールねじ is what the Japanese manuals call 送りネジ (feed screw); the English ones say "ball screw"
  ボールネジ: 'ball screw 送ネジ ボールネジ', 送ネジ: 'ball screw 送ネジ ボールネジ', ネジ: 'screw ネジ',
  消費: 'consumption 消費 supply 空気圧源 源', 消費量: 'consumption 消費 supply 空気圧源 源',
  設置: 'installation 設置 floor 床面積', 寸法: 'dimension 寸法 floor 床面積', 設置寸法: 'floor 床面積 設置 寸法', 幅: 'width 幅 floor 床面積', 奥行: 'depth 奥行 floor 床面積',
  角: 'square 角', コンベア: 'conveyor コンベア', チップ: 'chip チップ 切粉', 摺動: 'slide slideway 摺動',
  // the installation and NC chapters
  温度: 'temperature 温度', 湿度: 'humidity 湿度', 振動: 'vibration 振動', 地耐力: 'soil bearing 地耐力', 基礎: 'foundation 基礎 地耐力',
  接地: 'ground earth grounding 接地 アース', アース: 'ground earth grounding 接地 アース', 抵抗: 'resistance 抵抗', 電流: 'current 電流', ブレーカ: 'breaker ブレーカ', ヒューズ: 'fuse ヒューズ',
  電線: 'cable 電線 電源線 断面積', 電源線: 'cable 電線 電源線 断面積', ケーブル: 'cable 電線 電源線 ケーブル', 太さ: 'cross-section 断面積 太さ', 断面積: 'cross-section 断面積',
  電圧: 'voltage 電圧', トランス: 'transformer トランス', コンプレッサ: 'compressor コンプレッサ', 流量: 'flow 流量', 元圧: 'shop 工場エア 供給圧 元圧', レギュレータ: 'regulator レギュレータ',
  露点: 'dew 露点', 表示部: 'display 表示部', 表示器: 'display 表示部 表示器', 画面: 'display 表示部 画面', 操作パネル: 'operation panel 操作パネル', プログラム: 'program プログラム',
  入出力: 'interface i/o 入出力', 検出器: 'encoder 検出器',
};
// keys as the folded text spells them (送りネジ -> 送ネジ, 振り径 -> 振径)
for (const k of Object.keys(JA_DICT)) {
  const f = fold(k);
  if (f !== k && !(f in JA_DICT)) JA_DICT[f] = JA_DICT[k];
}
const JA_KEYS = Object.keys(JA_DICT).sort((a, b) => b.length - a.length);
// Japanese question wording, never a spec
const JA_DROP =
  /(を)?教えて(ください|下さい|くれ|ほしい)?|について|って(何|なに)?|とは|(何|なん|いくつ|どれ|どのくらい|どれくらい|どの程度|どんな|どういう)(mm|kg|kva|kw|本|個|度|ミリ|キロ)?|でしょうか|ですか|ますか|ません|ます|です|ください|下さい|知りたい|ありますか|ある|あり|できる|できます|可能|対応|使える|ほど|くらい|ぐらい|(の)?場合|のとき|(は)?標準|オプション/g;
const JA_GENERIC =
  /最高|最大|最小|最も|容量|作業能力|能力|仕様|機械|本機|マシン|数値|値|スペック|サイズ|大きさ|種類|形式|型式|形状|タイプ|一覧|全体|標準|ベッド上|所要|の場合|許容値|許容|上限|下限|条件|推奨|必要/g;
const JA_PARTICLE = /[のはをがにでとやもへ]|まで|から|より/;

// Qualifiers naming a unit of the machine: the answer must be that unit's row ("lower turret", "ATC", "sub spindle")
// strict: never taken as the concept's own wording ("tool spindle" is live-tool wording, but names its own unit)
// explains: words of a row label the qualifier accounts for ("I.D. turning tool" for a boring bar)
const QUALS: { name: string; q: RegExp; row: RegExp; strict?: boolean; explains?: RegExp; also?: (d: CovDoc) => boolean }[] = [
  { name: 'lower', q: /\blower\b|下刃物台|下側|ロア/g, row: /lower|下刃物台|下側|ロア|[(/]下|下[)/]|上下/ },
  { name: 'upper', q: /\bupper\b|上刃物台|上側|アッパ/g, row: /upper|上刃物台|上側|アッパ|[(]上[/)]|上下/ },
  { name: 'sub', q: /\b(r|sub|right|second|2nd)[- ]?spindle|\bsub\b|r側|r主軸|右側?の?主軸|サブ|背面|又兵衛|mata|第2主軸|第二主軸/g, row: /r-? ?spindle|r-side|\bsub\b|r側|r主軸|rサブ|サブ|又兵衛|mata/, also: (d) => !!d.bTravel },
  { name: 'atc', q: /\batc\b|magazine|tool changer|マガジン|自動工具交換|工具交換装置/g, row: /atc|magazine|tool changer|マガジン|自動工具交換|工具交換|stored tools|収納/ },
  { name: 'id', q: /\bi\.? ?d\.?(?= ?(tool|turning|bore|boring|bar|holder))|boring (bar|tool)|\bboring\b|ボーリングバー|ボーリング|内径工具/g, row: /i\. ?d\.|\bid\b|boring|ボーリング|内径/, explains: /^(turning|tool|bore|boring|bar|ボーリング|バー|内径)$/ },
  // the milling spindle of a machine with a B-axis head (JX, MX, NTRX), not a turret's rotary tool spindle
  { name: 'toolspindle', q: /(?<!(rotary|live|driven) )tool spindle|(?<!回転)工具主軸/g, row: /(?<!rotary )tool spindle|(?<!回転)工具主軸/, strict: true },
  { name: 'count', q: /how many(?! ?(kw|kva|mm|rpm|kg|lbs?|hp|liters?|litres?|gallons?|inch|inches|mpa|degrees?|tons?|amps?|volts?)\b)|number of|\bno\. ?of|何本/g, row: /number|\bno\b|本数|割出数|の数|positions|stations|stored|pcs/ },
];

interface CovDoc {
  ctext: string; // cnorm of group, item, option names, unit and the other-language labels
  ctoks: Set<string>;
  axes: string[];
  bTravel?: boolean; // a B-axis travel in mm with a figure: the slide that carries the sub spindle
}
export interface Term {
  src: string; // as asked, for messages
  test: (d: CovDoc) => boolean;
  byConcept: boolean; // part of the concept's own wording: covered on the concept's rows
  soft?: boolean;
  qual?: string; // a unit qualifier: lower, upper, sub, atc, id, count
  explains: (w: string) => boolean; // does the term account for this word of a row label?
}

function windowed(a: string, t: string, extra: number): boolean {
  for (let i = t.indexOf(a[0]); i >= 0; i = t.indexOf(a[0], i + 1)) {
    let j = 1;
    const end = Math.min(t.length, i + a.length + extra);
    for (let k = i + 1; j < a.length && k < end; k++) if (t[k] === a[j]) j++;
    if (j === a.length) return true;
  }
  return false;
}
/** Does a row have this word? English: a word of the row (or one it starts, for 4+ letters). Japanese: in the text, or with up to 2 characters between. */
function hasAlt(d: CovDoc, alt: string): boolean {
  if (/^[a-z0-9]+$/.test(alt)) {
    if (d.ctoks.has(alt)) return true;
    if (alt.length >= 4) for (const t of d.ctoks) if (t.startsWith(alt)) return true;
    return false;
  }
  if (alt.length === 1 && /[\u3400-\u9fff]/.test(alt)) return new RegExp(`${alt}(?![\u3400-\u9fff])`).test(d.ctext); // 径 in 加工径, not in 半径方向
  if (d.ctext.includes(alt)) return true;
  return alt.length >= 3 && /[\u0080-\uffff]/.test(alt) && windowed(alt, d.ctext, 2);
}
const altsOf = (s: string) => s.split(' ').filter(Boolean).map(fold);
/** A Japanese word: as written, its dictionary words, or its parts split into dictionary words. */
function jaTest(seg: string): (d: CovDoc) => boolean {
  const own = [seg, ...altsOf(JA_DICT[seg] ?? '')];
  const parts: string[][] = [];
  let rest = seg;
  let ok = true;
  while (rest) {
    const k = JA_KEYS.find((x) => rest.startsWith(x));
    if (k) {
      parts.push([k, ...altsOf(JA_DICT[k])]);
      rest = rest.slice(k.length);
    } else if (/^[぀-ゟ]/.test(rest) || rest.length === 1) rest = rest.slice(1); // a stray kana, a lone character
    else {
      const next = JA_KEYS.map((x) => rest.indexOf(x)).filter((i) => i > 0);
      const cut = next.length ? Math.min(...next) : rest.length;
      if (cut >= 2) ok = false; // a word the dictionary does not know: only the literal match counts
      rest = rest.slice(cut);
    }
  }
  return (d) => own.some((a) => hasAlt(d, a)) || (ok && parts.length > 1 && parts.every((p) => p.some((a) => hasAlt(d, a))));
}

/** An axis that names a spec (edition) of the machine: "Y-axis spec", 「Y軸仕様」. */
const EDITION_AXIS = /(?<![a-z0-9])[xyzbc][1-3]?\s*-?\s*(ax[ie]s|軸)?\s*-?\s*(spec(ification)?s?\b|仕様|type\b|version\b)/g;

const altCache = new Map<RegExp, RegExp[]>();
/** The top-level alternatives of a pattern, each as a global pattern. */
function alternatives(re: RegExp): RegExp[] {
  let out = altCache.get(re);
  if (out) return out;
  const parts: string[] = [];
  let depth = 0, cls = false, cur = '';
  const src = re.source;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (ch === '\\') { cur += ch + (src[i + 1] ?? ''); i++; continue; }
    if (cls) { if (ch === ']') cls = false; }
    else if (ch === '[') cls = true;
    else if (ch === '(') depth++;
    else if (ch === ')') depth--;
    else if (ch === '|' && depth === 0) { parts.push(cur); cur = ''; continue; }
    cur += ch;
  }
  parts.push(cur);
  out = parts.filter(Boolean).map((x) => new RegExp(x, 'g'));
  altCache.set(re, out);
  return out;
}

const explainer = (alts: string[]) => (w: string) =>
  alts.some((a) => a === w || (a.length >= 4 && w.startsWith(a)) || (/[\u0080-\uffff]/.test(w) && a.includes(w)));

/** The words of a row label that say what the row is: English words, Japanese dictionary words. */
export function labelWords(label: string): string[] {
  const t = cnorm(label);
  const out = (t.match(/[a-z]{3,}/g) ?? []).map(stem).filter((w) => !QSTOP.has(w) && !QGENERIC.has(w) && w !== 'hz');
  for (let i = 0; i < t.length; ) {
    const k = JA_KEYS.find((x) => t.startsWith(x, i));
    if (k) {
      out.push(k);
      i += k.length;
    } else i++;
  }
  return out;
}

/** The question's distinctive terms (machine name already removed). */
export function queryTerms(q: string, concept: Concept | null): Term[] {
  const text0 = norm(q).replace(/\bthru\b/g, 'through');
  // where the concept's own wording is: words there are covered on the concept's rows
  const spans: [number, number][] = [];
  // each alternative on its own: "how long a workpiece" is both "how long" and "long a workpiece"
  if (concept) for (const re of alternatives(concept.q)) for (const m of text0.matchAll(re)) if (m[0]) spans.push([m.index, m.index + m[0].length]);
  const inSpan = (a: number, b: number) => spans.some(([x, y]) => a < y && b > x); // a word the concept's wording touches ("station" in "stations")
  const out: Term[] = [];
  let text = text0;
  const blank = (a: number, b: number) => (text = text.slice(0, a) + ' '.repeat(b - a) + text.slice(b));
  for (const u of QUALS) {
    for (const m of text0.matchAll(u.q)) {
      if (!out.some((t) => t.src === m[0]))
        out.push({ src: m[0], test: (d) => u.row.test(d.ctext) || !!u.also?.(d), byConcept: !u.strict && inSpan(m.index, m.index + m[0].length), qual: u.name, explains: (w) => u.row.test(w) || !!u.explains?.test(w) });
      blank(m.index, m.index + m[0].length);
    }
  }
  // axis letters: the row must be about one of them (X, Z2, B1 ...); "Y-axis spec" / 「Y軸仕様」 names an edition, not an axis
  const axes = axesOf(text0.replace(EDITION_AXIS, ' '));
  if (axes.length) out.push({ src: axes.join('/').toUpperCase(), test: (d) => axisMatch(axes, d.axes), byConcept: false, explains: () => false });
  for (const m of text.matchAll(/(?<![a-z0-9])[xyzbc][1-3]?(?![a-z0-9])\s*(-?\s?ax[ie]s|軸)?/g)) blank(m.index, m.index + m[0].length);
  for (const m of text.matchAll(JA_DROP)) blank(m.index, m.index + m[0].length);
  for (const m of text.matchAll(/[^\s,.;:!?？！、。・()（）「」/×]+/g)) {
    const chunk = m[0];
    const at = m.index;
    if (!/[\u0080-\uffff]/.test(chunk) || /^[a-z0-9.-]+$/.test(chunk)) {
      // English words
      for (const w of chunk.matchAll(/[a-z]+/g)) {
        const word = w[0];
        if (QSTOP.has(word) || word.length < 2) continue;
        const st = stem(word);
        const by = inSpan(at + w.index, at + w.index + word.length);
        if (QSOFT[st] !== undefined && QGENERIC.has(st)) {
          const alts = altsOf(QSOFT[st]);
          out.push({ src: word, test: (d) => alts.some((a) => hasAlt(d, a)), byConcept: by, soft: true, explains: explainer(alts) });
          continue;
        }
        if (QGENERIC.has(word) || QGENERIC.has(st)) continue;
        const alts = [st, ...altsOf(SYNW[st] ?? SYNW[word] ?? '')];
        if (!out.some((t) => t.src === st)) out.push({ src: st, test: (d) => alts.some((a) => hasAlt(d, a)), byConcept: by, explains: explainer(alts) });
      }
      continue;
    }
    // Japanese words: split at particles, generic words removed; English letters inside ("nc装置") stay with them
    let pos = 0;
    for (const raw of chunk.split(JA_PARTICLE)) {
      const segAt = at + chunk.indexOf(raw, pos);
      pos += raw.length;
      const byC = !!concept && !!raw && (concept.q.test(raw) || inSpan(segAt, segAt + raw.length));
      // a generic word between two words splits them ("パーツキャッチャ最大ワーク" = パーツキャッチャ + ワーク); else it is dropped
      const parts = raw.split(JA_GENERIC).filter(Boolean);
      const pieces = parts.length > 1 && parts.every((x) => x.length >= 2) ? parts : [raw.replace(JA_GENERIC, '')];
      for (const piece of pieces) {
        const seg = fold(piece.replace(/^\d+(mm|kg|kw|kva)?/, ''));
        if (!seg || (/^[a-z0-9.-]+$/.test(seg) && QGENERIC.has(seg))) continue;
        if (seg.length === 1) {
          // one character: 上/下 name a turret, 径 is a size word, 軸 says nothing; any other kanji is a word ("色")
          const u = QUALS.find((x) => x.name === (seg === '下' ? 'lower' : seg === '上' ? 'upper' : ''));
          if (u) out.push({ src: seg, test: (d) => u.row.test(d.ctext), byConcept: byC, qual: u.name, explains: (w) => u.row.test(w) });
          else if (seg === '径') out.push({ src: seg, test: (d) => hasAlt(d, '径') || hasAlt(d, 'diameter'), byConcept: byC, soft: true, explains: explainer(['径', 'diameter']) });
          else if (/[\u3400-\u9fff]/.test(seg) && seg !== '軸') out.push({ src: seg, test: (d) => hasAlt(d, seg), byConcept: byC, explains: explainer([seg]) });
          continue;
        }
        if (/^[a-z]+$/.test(seg)) {
          const st = stem(seg);
          if (QSTOP.has(st) || QGENERIC.has(st)) continue;
          const alts = [st, ...altsOf(SYNW[st] ?? '')];
          out.push({ src: seg, test: (d) => alts.some((a) => hasAlt(d, a)), byConcept: byC, explains: explainer(alts) });
          continue;
        }
        if (!out.some((t) => t.src === seg)) out.push({ src: seg, test: jaTest(seg), byConcept: byC, explains: explainer([seg, ...altsOf(JA_DICT[seg] ?? '')]) });
      }
    }
  }
  // "what kind of turret", "タレット形式": not required, but the row that says "type" is the one asked for
  if (/\b(types?|kinds?|sorts?|styles?)\b|形式|種類|タイプ|方式/.test(text0)) {
    const alts = ['type', 'kind', '形式', '種類', '方式', 'タイプ'];
    out.push({ src: 'type', test: (d) => alts.some((a) => hasAlt(d, a)), byConcept: false, soft: true, explains: explainer(alts) });
  }
  return out;
}

export const CONCEPT_BY_ID = Object.fromEntries(CONCEPTS.map((c) => [c.id, c]));
export const CROSS_CONCEPTS = CONCEPTS.filter((c) => c.cross);

/**
 * The concept the question names: the first manual spec concept in the order above (most specific first),
 * unless a machine configuration concept applies (a strong one whenever the question says it; a weak one only
 * when no manual concept matches, the question asks whether the machine has it, or the manual concept is an
 * axis named with no travel word: "NT-Flex+ Y axis").
 */
export function detectConcept(q: string): Concept | null {
  const s = norm(q);
  const ok = (c: Concept) => c.q.test(s) && !(c.qNot && c.qNot.test(s));
  const manual = MANUAL_CONCEPTS.find(ok) ?? null;
  for (const c of CFG_CONCEPTS) {
    if (!ok(c)) continue;
    if (c.config === 'strong' || !manual || PRESENCE.test(s) || (manual.id === 'travel' && !TRAVEL_WORDS.test(s))) return c;
  }
  return manual;
}

const SIDE_Q = /\b(r|sub|right|second)[- ]?spindle|r側|r主軸|右側?の?主軸|サブ|背面|又兵衛|mata|第2主軸/;
const SIDE_ROW = /r-? ?spindle|r-side|sub|r側|r主軸|rサブ|サブ|又兵衛|mata/;
/** Axis letters a question names: "Z travel" -> ["z"], "B2 axis" -> ["b2"], "rapid X Z" -> ["x", "z"]. */
export function axesOf(q: string): string[] {
  const s = norm(q);
  return [...new Set([...s.matchAll(/(?<![a-z0-9])([xyzbc])([1-3])?(?![a-z0-9])/g)].map((m) => m[1] + (m[2] ?? '')))];
}
/** Axis names a row mentions: "Rapid feedrate (Z1/RZ(Z2)/Z3)" -> Z1, Z2, Z3. */
export function rowAxes(r: SpecRow): string[] {
  const s = N(`${r.group} ${r.item} ${/^col\d$/.test(r.option) ? '' : r.option}`);
  return [...new Set([...s.matchAll(/(?<![A-Za-z])([XYZBC])\s*(\d)?(?![a-z])/g)].map((m) => (m[1] + (m[2] ?? '')).toLowerCase()))];
}
const axisMatch = (want: string[], have: string[]) =>
  want.some((w) => have.some((h) => (w.length === 1 ? h[0] === w : h === w)));

// ---- typo tolerance (English only) -----------------------------------------------------------
// Corrections go only to the words sales use for specs, never to any word of the table ("sound" must not become "round").
const VOCAB =
  'spindle speed travel stroke weight capacity diameter length turning coolant hydraulic tailstock rapid traverse station stations chuck motor power supply footprint floor space height swing thrust nose through maximum machine machines which rotary milling driven turret heavy pressure control capacity range index angle swivel stations clearance'.split(' ');
/** Optimal string alignment distance, capped at 2. */
function osa(a: string, b: string): number {
  if (Math.abs(a.length - b.length) > 1) return 2;
  const d: number[][] = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 0; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
    }
  return d[a.length][b.length];
}

// ---- qualifiers: words that make a row a different spec ---------------------------------------
// "Spindle lock braking torque" (主軸ロック制動トルク = 主軸 / ロック / 制動 / トルク) is not the spindle torque, though it says
// both words of "主軸トルク". A row whose label has a qualifier the question did not ask for is never shown as the answer.
// family: the row has one of these words. pair: max/min, push/pull, only where the table also has the opposite row
// (a "Max. turning diameter" with no "Min." beside it is simply the turning diameter).
const QUAL_FAMILY: { name: string; re: RegExp }[] = [
  { name: 'lock', re: /\b(lock|locking|brake|braking|holding)\b|ロック|制動|ブレーキ|保持/ },
  { name: 'clamp', re: /\bclamp(ing|ed)?\b|クランプ/ },
];
const QUAL_PAIR: { name: string; a: RegExp; b: RegExp }[] = [
  { name: 'maxmin', a: /\bmax(imum)?\b\.?|最大|最高/g, b: /\bmin(imum)?\b\.?|最小|最低/g },
  { name: 'pushpull', a: /\bpush\b|押し?側|押し?/g, b: /\bpull\b|引き?側|引き?/g },
];
const QUAL_ASK: Record<string, RegExp> = {
  lock: QUAL_FAMILY[0].re,
  clamp: QUAL_FAMILY[1].re,
  maxmin: /\bmax|\bmin|largest|smallest|biggest|highest|lowest|least|most|最大|最小|最高|最低|上限|下限/,
  pushpull: /\bpush|\bpull|押|引/,
};
/** The question asks for this qualifier: "spindle lock torque", "最大推力 押し側". */
export const asksQualifier = (name: string, q: string) => QUAL_ASK[name].test(cnorm(q));
/** The words of a row label that make these qualifiers: 主軸ロック制動トルク -> ロック, 制動. */
export function qualifierWords(label: string, names: string[]): string[] {
  const t = cnorm(label);
  const out: string[] = [];
  for (const n of names) {
    const f = QUAL_FAMILY.find((x) => x.name === n);
    const res = f ? [new RegExp(f.re.source, 'g')] : QUAL_PAIR.filter((x) => x.name === n).flatMap((x) => [x.a, x.b]);
    for (const re of res) for (const m of t.matchAll(new RegExp(re.source, 'g'))) if (!out.includes(m[0].replace(/\.$/, ''))) out.push(m[0].replace(/\.$/, ''));
  }
  return out;
}

// ---- index ------------------------------------------------------------------------------------
export interface Hit {
  key: string; // model|edition|doc|page|group|item
  score: number;
  model: string;
  rows: SpecRow[]; // one table row: all its option columns
  concept: boolean; // the row is the question's concept
  miss?: string[]; // the question's terms this row does not cover (the answer gate)
  xp?: number; // ranking penalty for words in the label's brackets the question did not ask for (a condition: "1 ST/half rotation")
  quals?: string[]; // qualifiers of the row the question did not ask for (lock, clamp, max/min, push/pull): never the answer
  soft?: number; // how many of the question's soft words ("type", "option", "max") the row says
  extra?: number; // words of the label (outside brackets) the question did not ask for, an axis the question did not name included
  alt?: boolean; // a row of the concept's alt (the NC unit's own limits for an installation question): beside the answer, never it
}

const lk = (s: string) => N(s).replace(/[\s\-‐]+/g, '').toLowerCase();
export const hitKey = (r: SpecRow) => [r.model, r.edition, r.doc, r.page, r.group, r.item].join('|');
const OTHER = /^(.*) = (.*) \((\S+) p\.(.+)\)$/;

interface Doc {
  key: string;
  model: string;
  tf: Map<string, number>;
  len: number;
  first: SpecRow;
  rows: SpecRow[];
  text: string; // normalised "group › item"
  axes: string[];
  order: number;
  ctext: string; // for the answer gate: group, item, option names, unit, other-language labels
  ctoks: Set<string>;
  bTravel: boolean; // a B-axis travel figure in mm: the slide that carries the sub spindle
  cfg: boolean; // a machine configuration row: only configuration questions use it
  quals: string[]; // qualifier families and pairs the row's label has
  vtext: string; // the row's written values and notes ("Chip conveyor", "Option"): only to order the choices, never to answer
}

export type State = 'answer' | 'not-sure' | 'no-row' | 'nothing' | 'no-machine' | 'no-table' | 'no-edition' | 'cross' | 'cross-unsupported';

export interface Variant {
  edition: string;
  hits: Hit[];
}

export interface CrossEntry {
  model: string;
  edition: string;
  hit: Hit;
  max: number | null; // largest figure in the value (mm), null when it cannot be read reliably
}

export interface Answer {
  state: State;
  machine: Detected | null;
  concept: Concept | null;
  axes: string[];
  lang: 'en' | 'ja'; // the question's language
  hits: Hit[]; // ranked (one language, deduplicated): the answer first, then the other candidates
  main: Hit[]; // the answer: one row, or several sibling rows shown together (all Z axes, both pages of a row)
  variants: Variant[]; // the same spec in the machine's other editions, when the value differs
  sameIn: string[]; // other editions that give the same value
  cross: CrossEntry[];
  crossMin: number | null; // the figure the question asks for ("80 mm bar")
  missing: string[]; // not-sure: the question's words no candidate row says
  unasked: string[]; // not-sure: the words of the matching row that make it another spec ("lock", "braking")
  others: Hit[]; // answer: the other candidates worth showing (they say at least one of the question's words)
  notes?: { en: string; ja: string }[]; // configuration answers: what the question assumed that the machine does not have
  edition?: string; // no-edition: the spec the question names that the table has no rows for ("NT-Flex+")
}

/** Column labels for a row (see SpecIndex.columnLabels); lang: the language the labels are written in. */
export interface ColumnLabels {
  labels: string[];
  from: 'twin' | 'header' | 'bar';
  lang: 'en' | 'ja';
}

const DASH = /^[\s\-−–—‐ー―]+$/;
/** A cell that only says "none here" (−): a value, not a column label. */
export const isDash = (v: string) => DASH.test(v);
/** A cell that names a condition rather than giving a value ("Standard", "12000 min-1 spec."). */
export const isLabelCell = (v: string) =>
  !isDash(v) &&
  (!/\d/.test(v) || /(spec\.?|仕様時?)\s*(\((OP|op)\.?\))?$/.test(v.trim()) || (/仕様|spec/i.test(v) && /^[^\d±φ∅Ø.]/.test(v.trim()))); // "ATC…本仕様 (…付き)": a condition, not a figure
/** A column header that names a size or a version ("φ65, φ71", "12000 min-1 spec."). */
export const isHeaderCell = (v: string) =>
  (isLabelCell(v) && /\d/.test(v)) || /^(\s*[φ∅Ø]\s*\d+(\.\d+)?\s*(\((OP|op)\.?\))?\s*[,、/]?)+\s*$/.test(v);
const tableKey = (r: SpecRow) => [r.model, r.edition, r.lang, r.doc].join('|');
/** "Standa rd φ65 spec." (a PDF line break) -> "Standard φ65 spec." */
const tidyLabel = (s: string) => N(s).replace(/\bStanda ?rd\b/g, 'Standard').replace(/\s+/g, ' ').trim();
const pageNo = (p: string) => Number(/(\d+)\D*$/.exec(p)?.[1] ?? NaN);
const pageGap = (a: string, b: string) => (a === b ? 0 : Math.abs(pageNo(a) - pageNo(b)) || Infinity);
/** A figure as compared between the manuals: conversions and notes in brackets, spaces and dash styles ignored. */
const cellKey = (v: string) => (isDash(v) ? '-' : N(v).replace(/\[[^\]]*\]|\([^)]*\)/g, '').replace(/\s+/g, '').replace(/~|～|to/g, '-'));
/** Twin labels for our cells: one twin cell per cell, or per run of equal cells (a merged cell split in two). */
function alignColumns(ours: string[], theirs: [string, string][]): string[] | null {
  const a = ours.map(cellKey);
  const b = theirs.map(([v]) => cellKey(v));
  if (a.length === b.length && a.every((x, i) => x === b[i])) return theirs.map(([, l]) => l);
  const runs: number[] = []; // our cell -> run index
  a.forEach((x, i) => runs.push(i && x === a[i - 1] ? runs[i - 1] : (runs[i - 1] ?? -1) + 1));
  const heads = a.filter((x, i) => !i || x !== a[i - 1]);
  if (heads.length === b.length && heads.every((x, i) => x === b[i])) return runs.map((k) => theirs[k][1]);
  return null;
}

export interface AskOptions {
  k?: number;
  pick?: string; // a hit key the user chose: answer with exactly that row
}

/** Machines whose unlabelled spec columns were checked on the PDF to follow the bar-capacity columns (WT-150II p.APP-2 / 付録-2). */
const BAR_COLUMNS_CHECKED = new Set(['WT-150II']);

export class SpecIndex {
  private docs: Doc[] = [];
  private df = new Map<string, number>();
  private avg = 1;
  private vocab = new Map<string, number>(); // the words typos are corrected to, with their priority
  private known = new Set<string>(); // every English word of the table: never corrected
  readonly models: string[];
  private langsOf = new Map<string, Set<string>>();
  private tables = new Map<string, Doc[]>(); // one manual's table (model, edition, doc), in table order
  private byKey = new Map<string, Doc>();
  private byLabel = new Map<string, Doc[]>(); // model|doc|page|label: to find a row's twin in the other manual
  private manual = new Set<string>(); // machines with rows read from a manual (not only generated rows)
  /** The row's label in the other language: its twin's, or the one other machines use for the same label ('' if none). */
  otherLabel: (r: SpecRow) => string = () => '';

  /** Every edition label in a machine's rows ('' for the plain table). */
  editions(model: string): string[] {
    return [...new Set(this.docs.filter((d) => d.model === model).flatMap((d) => d.rows.map((r) => r.edition)))];
  }

  constructor(rows: SpecRow[]) {
    // English<->Japanese label pairs learned from rows that have a matching row in the other language
    const gloss = new Map<string, Map<string, number>>();
    for (const r of rows) {
      if (!r.other) continue;
      const o = r.other.split(' = ')[0];
      const k = lk(r.item);
      const c = gloss.get(k) ?? new Map<string, number>();
      c.set(o, (c.get(o) ?? 0) + 1);
      gloss.set(k, c);
    }
    const otherLabel = (this.otherLabel = (r: SpecRow) => {
      if (r.other) return r.other.split(' = ')[0];
      const c = gloss.get(lk(r.item));
      if (!c) return '';
      let best = '', n = 0;
      for (const [label, cnt] of c) if (cnt > n) { best = label; n = cnt; }
      return best;
    });
    const items = new Map<string, SpecRow[]>();
    for (const r of rows) {
      const key = hitKey(r);
      const list = items.get(key);
      if (list) list.push(r); else items.set(key, [r]);
      if (!isGenerated(r) && !isChapterRow(r)) this.manual.add(r.model);
    }
    // the manuals' languages; a machine with no manual: the languages of its catalog rows
    for (const r of rows) {
      if (this.manual.has(r.model) ? isGenerated(r) || isChapterRow(r) : isCfgRow(r)) continue;
      const ls = this.langsOf.get(r.model) ?? new Set<string>();
      ls.add(r.lang);
      this.langsOf.set(r.model, ls);
    }
    let order = 0;
    for (const [key, list] of items) {
      const r0 = list[0];
      const other = [...new Set(list.map(otherLabel))].join(' ');
      const text = `${r0.item} ${r0.item} ${r0.group} ${r0.unit} ${other}`;
      const tf = new Map<string, number>();
      for (const t of toks(text)) tf.set(t, (tf.get(t) ?? 0) + 1);
      let len = 0;
      for (const v of tf.values()) len += v;
      const opts = [...new Set(list.map((r) => (/^col\d$/.test(r.option) ? '' : r.option)))].join(' ');
      // a motor row that gives the torque in its value ("a/b kW (トルク n Nm)") is also the torque row
      const torque = list.some((r) => /トルク|torque|\d\s*n\s*[・·∙•.-]?\s*m(?![a-z])/i.test(N(r.value)));
      const ctext = cnorm(`${r0.group} › ${r0.item} ${opts} ${r0.unit} ${other}${torque ? ' torque トルク' : ''}`);
      const ctoks = new Set((ctext.match(/[a-z0-9]+/g) ?? []).map(stem));
      const axes = rowAxes(r0);
      const bTravel = axes.some((a) => a[0] === 'b') && /travel|slide|stroke|移動量|ストローク/i.test(N(r0.item)) && /mm/.test(r0.unit) && list.some((r) => /\d/.test(r.value));
      const gi = cnorm(`${r0.group} ${r0.item}`);
      const quals = QUAL_FAMILY.filter((f) => f.re.test(gi)).map((f) => f.name);
      const vtext = cnorm(list.map((r) => `${/\d/.test(r.value) && !/[a-z぀-ヿ㐀-鿿]{3,}/i.test(r.value) ? '' : r.value} ${r.remarks}`).join(' '));
      this.docs.push({ key, model: r0.model, tf, len, first: r0, rows: list, text: norm(`${r0.group} › ${r0.item}`), axes, order: order++, ctext, ctoks, bTravel, cfg: isCfgRow(r0), quals, vtext });
      for (const t of tf.keys()) this.df.set(t, (this.df.get(t) ?? 0) + 1);
      for (const w of N(`${r0.group} ${r0.item}`).toLowerCase().match(/[a-z]{5,}/g) ?? []) this.known.add(w);
    }
    // max/min and push/pull: a qualifier only where the same table has the opposite row
    const tables = this.tables;
    for (const d of this.docs) {
      const k = tableKey(d.first);
      const list = tables.get(k);
      if (list) list.push(d); else tables.set(k, [d]);
      this.byKey.set(d.key, d);
      const lk2 = [d.model, d.first.doc, d.first.page, lk(d.first.item)].join('|');
      const same = this.byLabel.get(lk2);
      if (same) same.push(d); else this.byLabel.set(lk2, [d]);
    }
    for (const list of tables.values())
      for (const p of QUAL_PAIR) {
        const side = (d: Doc, re: RegExp) => { re.lastIndex = 0; return re.test(cnorm(d.first.item)); };
        const rest = (d: Doc) => cnorm(d.first.item).replace(p.a, ' ').replace(p.b, ' ').replace(/[\s.]+/g, '');
        for (const d of list) {
          const [mine, theirs] = side(d, p.a) ? [p.a, p.b] : side(d, p.b) ? [p.b, p.a] : [null, null];
          if (!mine || !theirs) continue;
          if (list.some((o) => o !== d && side(o, theirs) && !side(o, mine) && rest(o) === rest(d))) d.quals.push(p.name);
        }
      }
    VOCAB.forEach((w, i) => this.vocab.set(w, VOCAB.length - i));
    this.avg = this.docs.reduce((a, d) => a + d.len, 0) / Math.max(1, this.docs.length);
    this.models = [...new Set(rows.map((r) => r.model))].sort();
  }

  langs(model: string): Set<string> {
    return this.langsOf.get(model) ?? new Set();
  }

  /** Does the table have rows read from this machine's manual spec table (not only configuration, catalog and installation or NC chapter rows)? */
  hasManual(model: string): boolean {
    return this.manual.has(model);
  }

  /** Does the machine have a row of this concept? */
  hasConceptRows(model: string, c: Concept): boolean {
    return this.docs.some((d) => d.model === model && !d.cfg && this.isConcept(c, d));
  }

  /** Does the machine have rows in one of these groups (the installation conditions, the NC specifications)? */
  hasGroup(model: string, groups: string[]): boolean {
    return this.docs.some((d) => d.model === model && groups.includes(d.first.group));
  }

  /** The machine's configuration rows as hits, in table order, both languages. */
  cfgHits(model: string): Hit[] {
    return this.docs.filter((d) => d.cfg && d.model === model).map((d) => ({ key: d.key, score: 0, model: d.model, rows: d.rows, concept: true }));
  }

  private fullText = new Map<string, string>();
  /**
   * Labels for a row's unlabelled columns (col1..colN), so a value is never shown without the option it belongs to:
   * from the twin row in the other manual (an English "R-spindle drive motor" ← its Japanese twin's "φA仕様 | φB仕様 (OP)"),
   * else the table's header line ("L-spindle: φA spec. | φB spec. (OP) | …"), else the table's bar capacity row when it
   * is split into the same columns ("A | B (OP)"). null when nothing labels them.
   */
  columnLabels(rows: SpecRow[]): ColumnLabels | null {
    if (rows.length < 2 || !rows.every((r) => /^col\d+$/.test(r.option)) || new Set(rows.map((r) => r.option)).size !== rows.length) return null;
    if (rows.some((r) => isLabelCell(r.value))) return null; // the row names its own conditions
    const d = this.byKey.get(hitKey(rows[0]));
    if (!d) return null;
    // 1. the twin row in the other manual, when its columns are named and its figures line up with these
    const o = OTHER.exec(rows[0].other);
    if (o) {
      const found = new Set<string>();
      let labels: string[] | null = null;
      for (const t of this.byLabel.get([d.model, o[3], o[4], lk(o[1])].join('|')) ?? []) {
        if (t.rows.some((r) => !r.option || /^col\d+$/.test(r.option) || isLabelCell(r.value))) continue;
        const l = alignColumns(rows.map((r) => r.value), t.rows.map((r) => [r.value, tidyLabel(r.option)] as [string, string]));
        if (l) { found.add(l.join('|')); labels = l; }
      }
      if (labels && found.size === 1) return { labels, from: 'twin', lang: rows[0].lang === 'en' ? 'ja' : 'en' };
    }
    const table = this.tables.get(tableKey(d.first)) ?? [];
    const at = table.indexOf(d);
    const cols = (x: Doc) => x.rows.length > 1 && x.rows.every((r) => /^col\d+$/.test(r.option));
    // 2. the nearest header line above it in the table, same number of columns, same or the previous page
    for (let i = at - 1; i >= 0; i--) {
      const h = table[i];
      if (!cols(h) || !h.rows.every((r) => isHeaderCell(r.value))) continue;
      if (h.rows.length !== rows.length || pageGap(h.first.page, d.first.page) > 1) return null;
      return { labels: h.rows.map((r) => tidyLabel(r.value)), from: 'header', lang: d.first.lang };
    }
    // 3. no header line: the bar capacity row, when it is split the same way into plain sizes ("A | B (OP)")
    //    Only for machines where the PDF was checked to confirm the columns follow the bar sizes; elsewhere it is a guess.
    if (!BAR_COLUMNS_CHECKED.has(d.first.model)) return null;
    const bar = table.find((x) => x.first.lang === d.first.lang && this.isConcept(CONCEPT_BY_ID.bar, x) && cols(x));
    if (!bar || bar === d || bar.rows.length !== rows.length || pageGap(bar.first.page, d.first.page) > 1) return null;
    const sizes = bar.rows.map((r) => /^\s*(\d+(?:\.\d+)?)\s*(?:\([\d.]+\))?\s*(\(op\.?\))?\s*$/i.exec(N(r.value)));
    if (sizes.some((m) => !m) || new Set(sizes.map((m) => m![1])).size !== sizes.length) return null;
    return { labels: sizes.map((m) => `φ${m![1]}${m![2] ? ' (OP)' : ''}`), from: 'bar', lang: d.first.lang };
  }

  /** Does any row of the machine say this term anywhere (label, value, note, either manual), in any of its wordings? */
  says(model: string, term: Term): boolean {
    let t = this.fullText.get(model);
    if (t === undefined) {
      t = cnorm(this.docs.filter((d) => d.model === model && !d.cfg).map((d) => `${d.ctext} ${d.rows.map((r) => `${r.value} ${r.remarks} ${r.unit}`).join(' ')}`).join(' \n '));
      this.fullText.set(model, t);
    }
    const w = cnorm(term.src);
    if (!w) return true;
    if (/^[a-z0-9 ]+$/.test(w) && new RegExp(`(^|[^a-z])${w.replace(/\s+/g, '\\s*')}${w.length < 4 ? '(?![a-z])' : ''}`).test(t)) return true;
    if (t.includes(w)) return true;
    return term.test({ ctext: t, ctoks: new Set((t.match(/[a-z0-9]+/g) ?? []).map(stem)), axes: [] });
  }

  /** "spindel" -> "spindle": an unknown English word of 5+ letters one edit away from one sales spec word. */
  fixTypos(q: string): string {
    return q.replace(/[A-Za-z]{5,}/g, (w) => {
      const lw = w.toLowerCase();
      if (this.vocab.has(lw) || this.known.has(lw) || this.known.has(lw.replace(/s$/, '')) || STOP.has(lw)) return w;
      let best = '', n = 0;
      for (const [v, cnt] of this.vocab) if (cnt > n && osa(lw, v) === 1) { best = v; n = cnt; }
      return best || w;
    });
  }

  private bm25(qt: string[], d: Doc): number {
    let s = 0;
    const n = this.docs.length;
    for (const t of qt) {
      const tf = d.tf.get(t);
      if (!tf) continue;
      const df = this.df.get(t) ?? 0;
      const idf = Math.log(1 + (n - df + 0.5) / (df + 0.5));
      s += (idf * tf * 2.2) / (tf + 1.2 * (0.25 + (0.75 * d.len) / this.avg));
    }
    return s;
  }

  isConcept(c: Concept, d: Doc): boolean {
    if (!c.row.test(d.text)) return false;
    if (c.rowNot && c.rowNot.test(d.text)) return false;
    if (c.unit && !d.rows.some((r) => c.unit!.test(r.unit) || c.unit!.test(r.value))) return false;
    return true;
  }

  /** Every row of a machine, scored for the question. Concept rows first. */
  score(q: string, model: string, concept: Concept | null, qLang: 'en' | 'ja', terms: Term[] = []): Hit[] {
    const qt = [...new Set(expand(q))];
    const low = norm(q);
    const side = SIDE_Q.test(low);
    const live = new RegExp(LIVE).test(low);
    const tail = /tail|心押|センタ|center|テール/.test(low);
    const howMany = /how many|number|本数|いくつ|何本/.test(low);
    const axes = concept?.axes ? axesOf(q) : [];
    const langs = this.langs(model);
    const out: Hit[] = [];
    for (const d of this.docs) {
      if (d.model !== model) continue;
      // configuration rows answer configuration questions only, and those questions only them
      if (d.cfg !== !!concept?.config) continue;
      let s = this.bm25(qt, d);
      const gi = d.text;
      const isC = concept ? this.isConcept(concept, d) && (!axes.length || axisMatch(axes, d.axes)) : false;
      // the answer gate: which of the question's terms this row does not say
      let missT = terms.filter((t) => !t.soft && !(isC && t.byConcept) && !t.test(d));
      if (isC && concept?.valueCovers && missT.length) {
        // "lower turret" on "Simultaneously controlled axes: Upper turret: 3 axes / Lower turret: 4 axes"
        const vt = cnorm(d.rows.map((r) => `${r.option} ${r.value} ${r.remarks}`).join(' '));
        const vd = { ctext: vt, ctoks: new Set((vt.match(/[a-z0-9]+/g) ?? []).map(stem)), axes: [] };
        missT = missT.filter((t) => !t.test(vd));
      }
      const miss = missT.map((t) => t.src);
      const isAlt = !isC && !!concept?.alt && this.isConcept(CONCEPT_BY_ID[concept.alt], d);
      const need = terms.filter((t) => !t.soft).length;
      // a word no label says but the row's written value does ("Chip conveyor … Option" in a weight row): a better choice, still no answer
      const vdoc = { ctext: d.vtext, ctoks: new Set(d.vtext.match(/[a-z0-9]+/g) ?? []), axes: [] };
      const inValue = miss.length ? terms.filter((t) => !t.soft && miss.includes(t.src) && t.test(vdoc)).length : 0;
      if (s <= 0 && !isC) {
        if (inValue) s = 0.5;
        else if (!need || miss.length) continue;
        else s = 1.5 * need; // a row that says every word only through synonyms ("boring bar shank" = I.D. tool mounting bore)
      }
      // main spindle unless the question names the R/sub spindle; live tooling and the tailstock only when asked
      if (!side && SIDE_ROW.test(gi)) s *= 0.6;
      if (!live && /rotary|milling|回転工具|ミーリング|driven/.test(gi)) s *= 0.6;
      if (!tail && /tail|心押/.test(gi)) s *= 0.6;
      if (gi.includes('(op') || gi.includes('option') || gi.includes('オプション')) s *= 0.9;
      if (/(^|› )number of/.test(gi) && !howMany) s *= 0.5;
      if (isC && concept) {
        let bonus = 100;
        concept.prefer?.forEach((p, i) => { if (p.test(gi)) bonus += 6 * ((concept.prefer?.length ?? 0) - i); });
        if (concept.avoid?.test(gi)) bonus -= 8;
        if (side && SIDE_ROW.test(gi)) bonus += 8;
        if (!side && SIDE_ROW.test(gi)) bonus -= 8;
        if (langs.has(qLang) && d.first.lang === qLang) bonus += 3;
        s += bonus;
      }
      const softN = terms.filter((t) => t.soft && t.test(d)).length;
      s += 3 * softN;
      // a qualifier the question did not ask for ("spindle lock braking torque" for "spindle torque"): lower, and never the answer
      const quals = d.quals.filter((n) => !asksQualifier(n, q));
      s -= 3 * quals.length;
      s += 20 * inValue;
      // a row that says more than was asked ranks a little lower: "coolant pump delivery" before "chip flush coolant pump delivery";
      // words in brackets name a condition of the same spec ("index time (half rotation)"), so they weigh less
      let xp = 0;
      let nb = 0;
      if (terms.length) {
        const extra = (label: string) => labelWords(label).filter((w) => !terms.some((t) => t.explains(w))).length;
        const item = N(d.first.item);
        const bare = item.replace(/[(（][^)）]*[)）]/g, ' ');
        // a row about one axis ("C-axis › braking torque") when the question names none: one more thing it did not ask
        const axisAsked = terms.some((t) => /^[XYZBC][1-3]?(\/|$)/.test(t.src));
        nb = extra(bare) + (d.axes.length && !axisAsked && /(^|[^a-z])[xyzbc]\d?\s*(-\s*axis|軸|\baxis)/.test(cnorm(`${d.first.group} ${d.first.item}`)) ? 1 : 0);
        xp = 1.5 * Math.min(4, Math.max(0, extra(item) - nb));
        s -= 1.5 * Math.min(4, nb) + xp;
      }
      s -= 200 * miss.length; // more than a concept's bonus: a row that covers the question beats one that does not
      out.push({ key: d.key, score: s, model: d.model, rows: d.rows, concept: isC, miss, xp, extra: nb, quals, soft: softN, alt: isAlt });
    }
    const ord = new Map(this.docs.map((d) => [d.key, d.order]));
    out.sort((a, b) => b.score - a.score || ord.get(a.key)! - ord.get(b.key)!);
    return out;
  }

  /** The concept's rows for every machine (cross-machine questions). */
  conceptRows(c: Concept): Hit[] {
    return this.docs.filter((d) => !d.cfg && this.isConcept(c, d)).map((d) => ({ key: d.key, score: 0, model: d.model, rows: d.rows, concept: true }));
  }

  doc(key: string): Doc | undefined {
    return this.docs.find((d) => d.key === key);
  }

  docOrder(key: string): number {
    return this.doc(key)?.order ?? 0;
  }

  /** Backwards-compatible plain ranking (no concept routing). */
  search(q: string, model: string | null, k = 5): Hit[] {
    const models = model ? [model] : this.models;
    return models.flatMap((m) => this.score(q, m, null, textLang(q))).sort((a, b) => b.score - a.score).slice(0, k);
  }
}

/** Remove the machine name (however it was typed) so its letters don't match spec labels: "SC-100X2" vs "X1/X2". */
export function stripModel(q: string, name: string): string {
  const k = mkey(name);
  const parts: string[] = [];
  for (let i = 0; i < k.length; i++) {
    if (k[i] === 'I' && k[i + 1] === 'I') {
      parts.push('(?:I[\\s\\-－‐]*I|2)'); // WT-150II, WT150-2
      i++;
    } else parts.push(k[i].replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  }
  const re = new RegExp(parts.join('[\\s\\-－‐]*'), 'gi');
  return N(q).toUpperCase().replace(/Ⅱ/g, 'II').replace(re, ' ').toLowerCase();
}

/** The same table row in both manuals shows up twice; keep the one in the question's language. */
export function dedupe(hits: Hit[], lang: 'en' | 'ja'): Hit[] {
  const out: Hit[] = [];
  const seen = new Map<string, number>();
  for (const h of hits) {
    const r = h.rows[0];
    const o = OTHER.exec(r.other);
    const own = `${r.doc}|${r.page}|${r.item}`;
    const key = o ? [own, `${o[3]}|${o[4]}|${o[1]}`].sort().join('#') : own;
    const at = seen.get(key);
    if (at === undefined) {
      seen.set(key, out.length);
      out.push(h);
    } else if (out[at].rows[0].lang !== lang && r.lang === lang && h.concept === out[at].concept) {
      // the twin in the question's language, unless it is not the concept row the first one was
      out[at] = { ...h, score: Math.max(h.score, out[at].score) };
    }
  }
  return out;
}

const TURRET = /turret|刃物台|タレット/i;

/** The figures of a hit, ignoring bracketed conversions: to compare editions. */
const sig = (hs: Hit[]) => hs.map((h) => h.rows.map((r) => r.value.replace(/[[(][^\])]*[\])]/g, '').replace(/\s+/g, '')).join(';')).join('#');

// Cross-machine: "which machines take 80 mm bar?" / "80mmのバーが通る機種は？" / "which is the lightest machine?" / "compare …"
const CROSS_Q =
  /\b(which|what|any|all|list)\s+(machines?|models?|lathes?)\b|\bmachines?\s+(that|with|which|can)\b|\b(which|what)\b(\s+\S+){0,3}?\s+(machines?|models?|lathes?)\b|\b(\w+est|most|least)\s+(\w+\s+)?(machines?|models?|lathes?)\b|\b(compare|comparison|versus|vs)\b|機種|どの機|どれ|モデル|比較|比べ/;
/** The largest figure in a value, in mm, or null when it cannot be read reliably. */
export function maxFigure(value: string, c: Concept): number | null {
  const v = N(value).replace(/\[[^\]]*\]/g, ' ').replace(/\((\d+(?:\.\d+)?)\)/g, ' ').replace(/\(op\.?\)/gi, ' ');
  const nums = (v.match(/\d+(?:\.\d+)?/g) ?? []).map(Number);
  if (!nums.length) return null;
  const max = Math.max(...nums);
  const range: Record<string, [number, number]> = { bar: [10, 150], turn_dia: [40, 1200], turn_len: [40, 3000] };
  const [lo, hi] = range[c.id] ?? [0, Infinity];
  return max >= lo && max <= hi ? max : null;
}

// ---- machine configuration answers --------------------------------------------------------------
// The "Machine configuration / 機械構成" rows are written by scripts/make-config-rows.mjs: one row per fact, and
// one row per tool unit whose option lines are Position / Type / Channel / Axes. This reads them by that wording.
type Side = 'left' | 'right' | 'center';
interface CfgUnit {
  hit: Hit;
  tier: 'upper' | 'lower';
  side: Side;
  type: 'turret' | 'b-turret' | 'tool-spindle' | 'fixed-turret';
}
function cfgUnit(h: Hit): CfgUnit | null {
  const item = N(h.rows[0].item);
  const tier = /^upper|^上/i.test(item) ? 'upper' : /^lower|^下/i.test(item) ? 'lower' : null;
  if (!tier || !/turret|tool spindle|タレット|工具主軸/i.test(item)) return null;
  const val = (re: RegExp) => N(h.rows.find((r) => re.test(N(r.option)))?.value ?? '');
  const pos = val(/^(position|位置)$/i);
  const typ = val(/^(type|形式)$/i);
  const side: Side = /^(left|左)/i.test(pos) ? 'left' : /^(right|右)/i.test(pos) ? 'right' : 'center';
  const type = /^(b-axis tool spindle|atc付き)/i.test(typ) ? 'tool-spindle' : /^(swivel|b軸旋回)/i.test(typ) ? 'b-turret' : /^(fixed|固定)/i.test(typ) ? 'fixed-turret' : 'turret';
  return { hit: h, tier, side, type };
}
/** "JX-250W (2 lower turrets)" -> "JX250W", "NT-Flex+" -> "NTFLEX+": an edition named in the question. */
const edKey = (s: string) => N(s).toUpperCase().replace(/\([^)]*\)/g, '').replace(/[^A-Z0-9+]/g, '');
const SIDE_WORD: Record<Side, { en: string; ja: string }> = {
  left: { en: 'on the left side', ja: '左側' },
  right: { en: 'on the right side', ja: '右側' },
  center: { en: 'in the centre (not on one side)', ja: '中央（左右の区別なし）' },
};

/**
 * Answer a machine configuration question from the machine's configuration rows: the row(s) of the concept in the
 * edition (spec) the question names, else the first; the other specs' rows as variants. null when the machine has
 * no configuration rows; 'fallback' when it has none for this concept and the concept has a manual fallback.
 */
export function cfgAnswer(index: SpecIndex, machine: Detected, concept: Concept, rest: string, q: string, base: Answer): Answer | 'fallback' | null {
  const all = index.cfgHits(machine.name);
  if (!all.length) return null;
  const lang = all.some((h) => h.rows[0].lang === base.lang) ? base.lang : all[0].rows[0].lang;
  const hs = all.filter((h) => h.rows[0].lang === lang);
  const is = (c: Concept) => (h: Hit) => c.row.test(norm(`${h.rows[0].group} › ${h.rows[0].item}`));
  const eds = [...new Set(hs.map((h) => h.rows[0].edition))].filter(Boolean);
  const qk = edKey(q);
  const named = eds.filter((e) => edKey(e) && qk.includes(edKey(e))).sort((a, b) => edKey(b).length - edKey(a).length)[0];
  const ed = named ?? eds[0] ?? '';
  const inEd = (e: string) => hs.filter((h) => h.rows[0].edition === e);
  // a concept's rows in a spec, else the machine-wide ones (parts catchers, live tooling ...)
  const pick = (c: Concept, e: string) => {
    const x = inEd(e).filter(is(c));
    return x.length ? x : inEd('').filter(is(c));
  };
  const units = (e: string) => (inEd(e).length ? inEd(e) : inEd('')).map(cfgUnit).filter((u): u is CfgUnit => !!u);
  const C = CONCEPT_BY_ID;
  const m = machine.name.replace(/³/g, '3');
  const notes: { en: string; ja: string }[] = [];

  const select = (e: string, note: boolean): Hit[] => {
    const say = (en: string, ja: string) => note && notes.push({ en, ja });
    switch (concept.id) {
      case 'cfg_turrets':
        return [...pick(C.cfg_turrets, e), ...units(e).map((u) => u.hit)];
      case 'cfg_layout':
        return [...pick(C.cfg_layout, e), ...pick(C.cfg_turrets, e)];
      case 'cfg_tailstock':
        return [...inEd(e).filter(is(concept)), ...(e ? inEd('').filter(is(concept)) : [])];
      case 'cfg_x3': {
        const x = pick(concept, e);
        return x.length ? x : pick(C.cfg_spindles, e);
      }
      case 'cfg_position': {
        const t = norm(rest).replace(/下さい|ください|以上|以下|上記|上限|下限/g, '');
        const up = /\b(upper|top)\b|上/.test(t);
        const low = /\b(lower|bottom)\b|下/.test(t);
        const tier = up !== low ? (up ? 'upper' : 'lower') : null;
        const l = /\bleft\b|左/.test(t);
        const r = /\bright\b(?![- ]?spindle)|右(?!側?の?主軸)/.test(t);
        const side: Side | null = l !== r ? (l ? 'left' : 'right') : null;
        const askTs = /tool spindle|工具主軸|\batc\b/.test(t);
        const askTurret = /turret|刃物台|タレット/.test(t);
        const allU = units(e);
        let us = allU;
        if (askTs) us = us.filter((u) => u.type === 'tool-spindle');
        if (tier) us = us.filter((u) => u.tier === tier);
        const what = { en: askTs ? 'tool spindle' : 'turret', ja: askTs ? '工具主軸' : 'タレット' };
        const tw = tier ? { en: tier, ja: tier === 'upper' ? '上' : '下' } : { en: '', ja: '' };
        if (!us.length) {
          say(`The ${m} has no ${tw.en ? tw.en + ' ' : ''}${what.en}. Its tool units are shown instead.`, `${m}に${tw.ja}${what.ja}はありません。代わりに工具ユニットの構成を示します。`);
          return [...pick(C.cfg_turrets, e), ...allU.map((u) => u.hit)];
        }
        if (side) {
          const at = us.filter((u) => u.side === side);
          if (at.length) us = at;
          else if (tier || askTs) {
            const sides = [...new Set(us.map((u) => u.side))];
            say(
              `The ${m}'s ${tw.en ? tw.en + ' ' : ''}${what.en} is ${sides.map((x) => SIDE_WORD[x].en).join(' and ')} (as seen from the front), not on the ${side}.`,
              `${m}の${tw.ja}${what.ja}は${sides.map((x) => SIDE_WORD[x].ja).join('・')}です（機械正面から見て）。${side === 'left' ? '左' : '右'}側ではありません。`,
            );
          } else {
            say(`No tool unit of the ${m} is on the ${side} side (as seen from the front).`, `${m}の${side === 'left' ? '左' : '右'}側（機械正面から見て）に工具ユニットはありません。`);
            us = allU;
          }
        }
        if (!askTs && askTurret && us.every((u) => u.type === 'tool-spindle'))
          say(`The ${m}'s ${tw.en ? tw.en + ' ' : ''}unit is a B-axis tool spindle with ATC, not a turret.`, `${m}の${tw.ja ? tw.ja + '部' : ''}ユニットはATC付きB軸工具主軸で、タレットではありません。`);
        return us.map((u) => u.hit);
      }
      default:
        return pick(concept, e);
    }
  };

  const main = select(ed, true);
  if (!main.length) {
    if (concept.fallback) return 'fallback';
    return { ...base, concept, state: index.hasManual(machine.name) ? 'no-row' : 'no-table' };
  }
  // the same facts in the machine's other specs (NT-Flex / NT-Flex+, JX-250S / JX-250W ...)
  const variants: Variant[] = [];
  const sameIn: string[] = [];
  if (ed && main.some((h) => h.rows[0].edition === ed)) {
    for (const e of eds) {
      if (e === ed) continue;
      const vs = select(e, false).filter((h) => h.rows[0].edition === e);
      if (!vs.length) continue;
      if (sig(vs) === sig(main.filter((h) => h.rows[0].edition === ed))) sameIn.push(e);
      else variants.push({ edition: e, hits: vs.slice(0, 8) });
    }
  }
  // other configuration rows worth a look: the other units (position), the units (layout)
  const shown = new Set(main.map((h) => h.key));
  const others = concept.id === 'cfg_position' || concept.id === 'cfg_layout' ? units(ed).map((u) => u.hit).filter((h) => !shown.has(h.key)) : [];
  return { ...base, concept, state: 'answer', main: main.slice(0, 8), hits: [...main, ...others], variants, sameIn, others: others.slice(0, 4), notes };
}

/**
 * The option lines a question picks: the voltage it names ("200V", 「400Vでの」) or, for the spindle–motor combinations,
 * the spindle size ("φ65", "65 mm", "65"). null when it names neither.
 */
export function optionPicker(q: string, dia: boolean): ((option: string) => boolean) | null {
  const s = norm(q);
  const v = /(?<![\d.])(\d{3})\s*(v|vac|volts?|ボルト)(?![a-z])/.exec(s);
  if (v) {
    const re = new RegExp(`(^|[^\\d.])${v[1]}\\s*v(?![a-z])`, 'i');
    return (o) => re.test(o);
  }
  if (!dia) return null;
  const d = /[φϕø∅]\s*(\d{2,3})(?!\d)/.exec(s) ?? /(?<![\d./])(\d{2,3})\s*(mm|ミリ)/.exec(s) ?? /(?<![\d./φ])(\d{2,3})(?![\d./]|\s*(kw|kva|v\b|a\b|%|min))/.exec(s);
  if (!d) return null;
  const re = new RegExp(`[φϕø∅]\\s*${d[1]}(?!\\d)`, 'i');
  return (o) => re.test(o);
}

export function makeAsk(index: SpecIndex, detect: (q: string) => Detected | null) {
  return (q: string, opts: AskOptions | number = {}): Answer => {
    const o: AskOptions = typeof opts === 'number' ? { k: opts } : opts;
    const k = o.k ?? 5;
    const qLang = textLang(q);
    const machine = detect(q);
    const base: Answer = { state: 'nothing', machine, concept: null, axes: [], lang: qLang, hits: [], main: [], variants: [], sameIn: [], cross: [], crossMin: null, missing: [], unasked: [], others: [] };
    if (machine && !machine.inTable) return { ...base, state: 'no-table' };
    // A '+' spec named ("NT-Flex+", "Flex plus") that the table has no rows for: never answer with the plain machine's rows.
    if (machine) {
      const nm = N(machine.name).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const tail = nm.split(/[- ]/).pop() ?? nm;
      if (new RegExp(`(${nm}|${tail})\\s*(\\+|plus\\b|プラス)`, 'i').test(N(q)) && !index.editions(machine.name).some((e) => /\+|plus|プラス/i.test(e))) {
        return { ...base, state: 'no-edition', edition: `${machine.name}+` };
      }
    }
    // A second machine named ("WT-150II vs WT-150V"): a question across machines, never one machine's row.
    const second = machine ? detect(stripModel(q, machine.name)) : null;
    const multi = !!second && second.name !== machine?.name;
    let rest = index.fixTypos(machine ? stripModel(q, machine.name) : N(q)).replace(/\bthru\b/gi, 'through');
    // other machines' names are no spec words ("wt" of WT-150V)
    for (const m of index.models) if (mkey(rest).includes(mkey(m)) || mkey(rest).includes(mkey(m).replace(/II/g, '2'))) rest = stripModel(rest, m);
    let concept = detectConcept(rest);
    // a machine configuration question: answered from the machine's configuration rows
    if (concept?.config && machine && !multi) {
      const c = cfgAnswer(index, machine, concept, rest, q, { ...base, concept });
      if (c === 'fallback') concept = CONCEPT_BY_ID[concept.fallback!];
      else if (c) return c;
    }
    // a manual concept the machine has no row of: its fallback ("spindle–motor combination" -> the spindle motor rows)
    // (the words of the concept asked for still count as said by the fallback's rows: "compressor" on the air supply row)
    let asked: Concept | null = null;
    if (concept && !concept.config && concept.fallback && machine && !multi && !index.hasConceptRows(machine.name, concept)) {
      asked = concept;
      concept = CONCEPT_BY_ID[concept.fallback];
    }
    const axes = concept?.axes ? axesOf(rest) : [];
    base.concept = concept;
    base.axes = axes;

    if (!machine || multi) {
      const asksList = multi || CROSS_Q.test(norm(rest)) || (concept?.cross && /\d/.test(rest));
      if (!asksList) return { ...base, state: 'no-machine' };
      if (!concept?.cross) return { ...base, machine: null, state: 'cross-unsupported' };
      const num = /(\d+(?:\.\d+)?)\s*(mm|ミリ|φ|ø)?/i.exec(N(rest).replace(/[φø∅]\s*(\d)/gi, '$1'));
      const min = num ? Number(num[1]) : null;
      const per = new Map<string, Hit[]>();
      for (const h of index.conceptRows(concept)) {
        const list = per.get(h.model) ?? [];
        list.push(h);
        per.set(h.model, list);
      }
      const cross: CrossEntry[] = [];
      for (const [model, hs] of per) {
        // one language per machine: the question's when the machine has it
        const lang = hs.some((h) => h.rows[0].lang === qLang) ? qLang : hs[0].rows[0].lang;
        const own = hs.filter((h) => h.rows[0].lang === lang);
        const seenEd = new Set<string>();
        for (const h of own) {
          const ed = h.rows[0].edition;
          if (seenEd.has(ed)) continue; // the first concept row of each edition (the table's main one)
          seenEd.add(ed);
          const max = h.rows.reduce<number | null>((m, r) => {
            const f = maxFigure(r.value, concept);
            return f === null ? m : Math.max(m ?? 0, f);
          }, null);
          cross.push({ model, edition: ed, hit: h, max });
        }
      }
      cross.sort((a, b) => (b.max ?? -1) - (a.max ?? -1) || (a.model < b.model ? -1 : 1));
      return { ...base, machine: null, state: 'cross', cross, crossMin: min };
    }
    if (!machine) return { ...base, state: 'no-machine' };
    // A machine with no manual table here (only configuration and catalog rows): a catalog figure answers,
    // anything else is "no manual spec table yet", never a nearby row.
    const noManual = !index.hasManual(machine.name);
    const finish = (x: Answer): Answer => (noManual && x.state !== 'answer' ? { ...x, state: 'no-table' } : x);

    const terms = queryTerms(rest, concept && asked ? { ...concept, q: new RegExp(`${concept.q.source}|${asked.q.source}`) } : concept);
    const scored = index.score(rest, machine.name, concept, qLang, terms);
    let ranked = dedupe(scored, qLang);

    // The user picked a row from the "not sure" list or a cross-machine list.
    if (o.pick) {
      const picked = scored.find((h) => h.key === o.pick);
      if (picked) ranked = [picked, ...ranked.filter((h) => h.key !== o.pick)];
    }
    if (ranked.length) {
      // one language per answer: the other candidates come from the same manual as the top one
      const l = ranked[0].rows[0].lang;
      ranked = [ranked[0], ...ranked.slice(1).filter((h) => h.rows[0].lang === l)];
    }
    const hits = ranked.slice(0, k);
    const res: Answer = { ...base, hits };

    if (!o.pick) {
      if (concept && !scored.some((h) => h.concept)) {
        // "WT-100 tailstock": no tailstock row in the manual, so the configuration says whether it has one
        // (never for a tailstock figure: "tailstock stroke" stays "no such row")
        const cf = concept.id === 'tailstock' ? CONCEPT_BY_ID.cfg_tailstock : null;
        const c = cf && !cf.qNot?.test(norm(rest)) ? cfgAnswer(index, machine, cf, rest, q, { ...base, concept: cf }) : null;
        if (c && c !== 'fallback' && c.state === 'answer') return c;
        // no installation row, but the NC unit's own limit: offered as a choice, never as the answer
        if (concept.alt && scored.some((h) => h.alt)) {
          const alts = ranked.filter((h) => h.alt);
          return finish({ ...res, state: 'not-sure', hits: [...alts, ...ranked.filter((h) => !h.alt)].slice(0, k) });
        }
        return finish({ ...res, state: 'no-row' });
      }
      if (!ranked.length) return finish({ ...res, state: 'nothing' });
      const t = ranked[0];
      // The gate: the top row must say every distinctive word of the question. The reason names only words
      // the machine's table really never says (not "hz" when a row reads 50/60 Hz): else no reason at all.
      if (t.miss?.length) return finish({ ...res, state: 'not-sure', missing: terms.filter((x) => t.miss!.includes(x.src) && !index.says(machine.name, x)).map((x) => x.src) });
      // ... and no qualifier the question did not ask for ("spindle lock braking torque" for "spindle torque")
      if (t.quals?.length) return finish({ ...res, state: 'not-sure', unasked: qualifierWords(`${t.rows[0].group} ${t.rows[0].item}`, t.quals) });
      // a concept asked, and the top row is not one of its rows: it says only the unit the question named ("R-spindle"
      // in "kVA without R-spindle"), never the spec asked for
      if (concept && !t.concept && terms.some((x) => !x.soft) && terms.filter((x) => !x.soft).every((x) => x.qual))
        return finish({ ...res, state: 'not-sure', hits: [...ranked.filter((h) => h.concept), ...ranked.filter((h) => !h.concept)].slice(0, k) });
      if (!concept || !t.concept) {
        // No concept: trust the keyword match only when it is clear. A rival is another row that also covers
        // the question but gives a different value (the same value in another unit or manual is no rival).
        const need = terms.filter((x) => !x.soft).length;
        // a row without the soft word the top row has ("type" in "turret type") is no rival
        const rivals = ranked.slice(1).filter((h) => !h.miss?.length && sig([h]) !== sig([t]) && (h.soft ?? 0) >= (t.soft ?? 0));
        const rival = rivals[0];
        // a rival that differs only by a bracketed condition is a variant of the same spec: its bracket penalty does not count
        const [a, b] = [t.score, rival ? rival.score + (rival.xp ?? 0) : 0];
        // the same label with another value ("Index time (1 ST)" / "Index time (half rotation)", upper / lower turret)
        const bare = (h: Hit) => labelWords(N(h.rows[0].item).replace(/[(（][^)）]*[)）]/g, ' ')).join(' ');
        const variant = rivals.some((h) => bare(h) === bare(t));
        // a label that says two or more things the question did not ("C-axis braking torque" for "spindle torque")
        const sure = (a >= 4.5 || need >= 2) && b <= a * 0.75 && !variant && (t.extra ?? 0) < 2;
        if (!sure) return finish({ ...res, state: 'not-sure' });
      }
    }

    // The answer, with its sibling rows
    const top = ranked[0];
    const t0 = top.rows[0];
    const sameDoc = (h: Hit) => h.rows[0].doc === t0.doc && h.rows[0].edition === t0.edition && h.rows[0].lang === t0.lang;
    const main: Hit[] = [top];
    // No turret named: the same spec of the other turret goes with it (upper and lower turret together, not one of them alone)
    const anyTurret = !terms.some((x) => x.qual === 'lower' || x.qual === 'upper');
    const ukey = (r: SpecRow) => labelWords(r.item).filter((w) => w !== 'number').join(' ');
    for (const h of scored) {
      if (h.key === top.key || !sameDoc(h)) continue;
      const r = h.rows[0];
      const continued = r.group === t0.group && r.item === t0.item; // the same row split over two pages
      const sibling = !o.pick && top.concept && h.concept && concept?.bundle && !h.miss?.length;
      // the other turrets' row of the same spec (a concept answer: the concept's rows; else rows that say every word asked)
      const turret = !o.pick && anyTurret && (top.concept ? h.concept : !top.concept) && !h.miss?.length && !h.quals?.length && TURRET.test(t0.group) && TURRET.test(r.group) && r.group !== t0.group && ukey(r) === ukey(t0);
      if (continued || sibling || turret) main.push(h);
    }
    main.sort((a, b) => index.docOrder(a.key) - index.docOrder(b.key));
    if (main.length > 8) main.splice(8);

    // The same spec in the machine's other editions
    const variants: Variant[] = [];
    const sameIn: string[] = [];
    const same_: Hit[] = [];
    const eds = [...new Set(scored.filter((h) => h.rows[0].lang === t0.lang).map((h) => h.rows[0].edition))].filter((e) => e !== t0.edition);
    for (const ed of eds) {
      const inEd = scored.filter((h) => h.rows[0].edition === ed && h.rows[0].lang === t0.lang);
      const same = inEd.find((h) => lk(h.rows[0].item) === lk(t0.item) && lk(h.rows[0].group) === lk(t0.group)) ?? inEd.find((h) => lk(h.rows[0].item) === lk(t0.item));
      const pickEd = same ?? (top.concept ? inEd.find((h) => h.concept) : undefined);
      if (!pickEd) continue;
      const p0 = pickEd.rows[0];
      const vs: Hit[] = [pickEd];
      for (const h of inEd) {
        if (h.key === pickEd.key || h.rows[0].doc !== p0.doc) continue;
        const continued = h.rows[0].group === p0.group && h.rows[0].item === p0.item;
        const sibling = !o.pick && top.concept && h.concept && concept?.bundle;
        if (continued || sibling) vs.push(h);
      }
      vs.sort((a, b) => index.docOrder(a.key) - index.docOrder(b.key));
      if (sig(vs) === sig(main)) {
        sameIn.push(ed);
        same_.push(...vs);
      } else variants.push({ edition: ed, hits: vs.slice(0, 8) });
    }
    // rows already shown, or said by "Same value in: ..." (not repeated as other rows)
    const shown = new Set([...main, ...variants.flatMap((v) => v.hits), ...same_].map((h) => h.key));
    const rest2 = ranked.filter((h) => !shown.has(h.key));
    const need = terms.filter((x) => !x.soft).length;
    // Other rows worth showing: the concept's rows, or rows that say at least one of the question's words
    // (an installation answer: the NC unit's own limit of the same kind first, so it is not missed)
    const others = rest2
      .filter((h) => (top.concept ? h.concept || h.alt : false) || (need > 0 && (h.miss?.length ?? 0) < need) || (!need && h.score > 0))
      .sort((a, b) => Number(!!b.alt && !b.miss?.length) - Number(!!a.alt && !a.miss?.length))
      .slice(0, 4);
    // the voltage or spindle size the question names picks the option lines ("200 V" of the current per voltage)
    const pick = concept?.narrow ? optionPicker(rest, concept.id === 'comb') : null;
    const nar = (h: Hit): Hit => {
      if (!pick) return h;
      const rows = h.rows.filter((r) => pick(N(r.option)));
      return rows.length ? { ...h, rows } : h;
    };
    return finish({ ...res, state: 'answer', main: main.map(nar), variants: variants.map((v) => ({ ...v, hits: v.hits.map(nar) })), sameIn, hits: [top, ...rest2].slice(0, k), others });
  };
}
