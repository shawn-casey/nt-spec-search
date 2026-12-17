// Machine configuration rows for the spec table, generated from the machine-layout data of the
// Nakamura-Tome Learning Center repository (a sibling repository: its data files are read from there,
// never copied here).
//
//   node --experimental-strip-types scripts/make-config-rows.mjs <path to that repository> [--write]
//   npm run specs:config -- ../nakamura-tome-learning-center --write
//
// Input, from <repo>/src/data/: models.ts (configs, units, right side, options, sources), notes.ts,
// options.ts (parts catchers and tailstock types from the Options Guide) and specs.ts (catalog sizes).
// Every row cites the document the fact comes from: General Catalog E0701 with its pages, the Options Guide
// Ver.4.0 (Feb 2024), or the maker's or a distributor's web page for machines newer than the catalog.
//
// Rows written, each in English and Japanese, linked by Pair ID:
//   group "Machine configuration / 機械構成", status "cat", per configuration (Edition = the spec's name
//   when a machine has more than one): layout, number of turrets / tool units, each unit (position, type,
//   channel, axes), number of spindles, channels, Y axis per unit, right-spindle X travel, tailstock,
//   B axis / ATC; per machine: tailstock types and parts catchers (Options Guide);
//   group "Machine configuration", status "dv" (derived from manual rows already in the table): live
//   tooling and on which turret, and the total of the turrets' tool stations, only where they follow
//   strictly from the manual rows and the layout;
//   group "Catalog specifications / カタログ仕様", status "cat": max. turning diameter and length, bar
//   capacity and chuck size, ONLY for machines that have no manual spec table here.
//
// Left and right are as in the catalog's front view: the left (L) spindle on the left, the right spindle on
// the right. The layout data draws its machine diagrams that way (MachineDiagram.tsx: view "FRONT / 正面図")
// and places each turret on the side of the spindle it mainly serves (notes.ts, "positions").
//
// Always writes src/data/private/configRows.json. With --write it also backs up specTable.json once
// (specTable.before-config.json), replaces earlier generated rows (status cat/dv) in specTable.json with
// these, and writes "Nakamura-Tome spec table (master) with configuration.xlsx" to upload on the Update data page.
//
// The search reads these rows by their wording (src/lib/specSearch.ts, "machine configuration"): keep the
// group and item names and the first words of the Position and Type values in step with it.
import { copyFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { register } from 'node:module';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { SPEC_SITE } from '../src/data/specSite.ts';
import { ensureIds, SHEET_COLS, toRecords } from '../src/lib/specSheet.ts';

const args = process.argv.slice(2);
const srcRoot = args.find((a) => !a.startsWith('--'));
const WRITE = args.includes('--write');
if (!srcRoot || !existsSync(join(srcRoot, 'src/data/models.ts'))) {
  console.error('Usage: node --experimental-strip-types scripts/make-config-rows.mjs <layout data repository> [--write]');
  process.exit(1);
}

// That repository is a Vite app: its imports have no file extension, and its i18n module imports React for
// a hook the data never calls. Resolve "./x" to "./x.ts" and give React a stand-in.
register(
  'data:text/javascript,' +
    encodeURIComponent(`
export async function resolve(spec, ctx, next) {
  if (spec === 'react') return { url: 'data:text/javascript,export const useSyncExternalStore = () => undefined; export default {};', shortCircuit: true };
  if (/^\\.\\.?\\//.test(spec) && !/\\.[cm]?[jt]sx?$/.test(spec)) {
    try { return await next(spec + '.ts', ctx); } catch { /* not a .ts file */ }
  }
  return next(spec, ctx);
}`),
);
const dataFile = (f) => pathToFileURL(resolve(srcRoot, 'src/data', f)).href;
const { MODELS } = await import(dataFile('models.ts'));
const { CATCHERS, CATCHER_INFO, TAILSTOCK_TYPES } = await import(dataFile('options.ts'));
const { SPECS } = await import(dataFile('specs.ts'));

const priv = fileURLToPath(new URL('../src/data/private/', import.meta.url));
const L = (en, ja) => ({ en, ja });
const GROUP = L('Machine configuration', '機械構成');
const CAT_GROUP = L('Catalog specifications', 'カタログ仕様');
const GUIDE_DOC = 'Options-Guide-Ver.4.0'; // the site shows it as "Options Guide Ver.4.0 (Feb 2024)"
const ID_BASE = 80001; // generated rows get IDs from R80001, clear of the manual rows and of rows added later
const plain = (s) => s.replace(/²/g, '2').replace(/³/g, '3');
const tableName = Object.fromEntries(Object.entries(SPEC_SITE).map(([name, id]) => [id, name]));
const nameOf = (model) => tableName[model.id] ?? plain(model.plainName);

// ---- the manual rows already in the table (for "no manual table" and the derived rows) -----------------
const tablePath = join(priv, 'specTable.json');
const backupPath = join(priv, 'specTable.before-config.json');
const table = JSON.parse(readFileSync(tablePath, 'utf8'));
const manual = ensureIds(toRecords(table).filter((r) => r.s !== 'cat' && r.s !== 'dv' && r.s !== 'lc'));
const manualModels = new Set(manual.map((r) => r.m));

// ---- sources ----------------------------------------------------------------------------------
const catalogPage = (s) => /General Catalog E0701 \(Dec 2024\), p\.(.+)$/.exec(s.label.en)?.[1];
const webSrc = (s) => {
  const u = new URL(s.url);
  return { d: u.hostname.replace(/^www\./, ''), p: (u.pathname.replace(/^\/|\/$/g, '') + u.search) || '/' };
};
/** The layout's source: the catalog pages, or for a spec announced after the catalog, its own announcement. */
function layoutSource(model, cfg) {
  if (cfg?.alias) {
    const own = model.sources.find((s) => s.url && s.label.en.includes(cfg.alias));
    if (own && cfg.optional) return webSrc(own);
  }
  for (const s of model.sources) {
    const p = catalogPage(s);
    if (p) return { d: 'E0701', p: plain(p).replace(/\s*\(.*\)$/, '') };
  }
  return webSrc(model.sources.find((s) => s.url));
}
const citesGuide = (model) => model.sources.some((s) => /Options Guide/.test(s.label.en));
/** Tailstock facts: the Options Guide where the machine is in it, else the catalog, else the spec's announcement or product page. */
function tailstockSource(model, cfg) {
  const ts = (model.options ?? []).find((o) => o.tailstock);
  if (ts?.note) {
    const cfgWith = model.configs.find((c) => c.alias && ts.note.en.includes(c.alias));
    const own = cfgWith && model.sources.find((s) => s.url && s.label.en.includes(cfgWith.alias));
    if (own) return webSrc(own);
  }
  if (citesGuide(model)) return { d: GUIDE_DOC, p: 'Tailstock' };
  return layoutSource(model, cfg);
}

// ---- words ------------------------------------------------------------------------------------
const TIER = { upper: L('Upper', '上'), lower: L('Lower', '下') };
const SIDE = {
  left: L('Left side (L-spindle side, as seen from the front)', '左側（L側主軸側、機械正面から見て）'),
  right: L('Right side (R-spindle side, as seen from the front)', '右側（R側主軸側、機械正面から見て）'),
  center: L('Centre (not on one side)', '中央（左右の区別なし）'),
};
const SIDE_SHORT = { left: L('left', '左'), right: L('right', '右'), center: L('', '') };
const TYPE = {
  turret: L('Turret', 'タレット'),
  'b-turret': L('Swiveling B-axis turret', 'B軸旋回タレット'),
  'tool-spindle': L('B-axis tool spindle with ATC', 'ATC付きB軸工具主軸'),
  'fixed-turret': L('Fixed turret: indexes only, no axis travel', '固定タレット（割出しのみ、軸移動なし）'),
};
const AX = (axes, opt, lang) => (lang === 'en' ? axes.join(', ') + (opt.length ? ` (${opt.join(', ')} option)` : '') : axes.join('・') + (opt.length ? `（${opt.join('・')}はオプション）` : ''));
const cat2 = (...ts) => {
  const xs = ts.filter(Boolean);
  return xs.length ? L(xs.map((x) => x.en).join(' '), xs.map((x) => x.ja).join('')) : null;
};

/** The unit's name as a row item: "Upper turret", "Upper turret (left)", "Lower turret (fixed)", "Upper tool spindle (B-axis, ATC)". */
function unitName(u, all) {
  const twin = all.filter((x) => x.tier === u.tier && x.type === u.type).length > 1;
  const side = twin && u.slot !== 'center' ? SIDE_SHORT[u.slot] : null;
  const t = TIER[u.tier];
  if (u.type === 'tool-spindle') return L(`${t.en} tool spindle (B-axis, ATC)`, `${t.ja}部工具主軸（B軸・ATC）`);
  if (u.type === 'b-turret') return L(`${t.en} turret (B-axis)`, `${t.ja}タレット（B軸）`);
  if (u.type === 'fixed-turret') return L(`${t.en} turret (fixed)`, `${t.ja}タレット（固定式）`);
  return side ? L(`${t.en} turret (${side.en})`, `${t.ja}タレット（${side.ja}）`) : L(`${t.en} turret`, `${t.ja}タレット`);
}
const isTurret = (u) => u.type !== 'tool-spindle';
/** "Tailstock spec" stays as it is; "Standard" becomes "the Standard spec". */
const specOf = (label) => L(/spec$/i.test(label.en) ? label.en : `${label.en} spec`, /仕様$/.test(label.ja) ? label.ja : `${label.ja}仕様`);
const lowerFirst = (s) => s[0].toLowerCase() + s.slice(1);
const n = (k, one, many) => `${k} ${k === 1 ? one : many}`;

/** "2 turrets (upper and lower)" / "タレット2台（上・下）". */
function countText(units) {
  const tur = units.filter(isTurret);
  const ts = units.filter((u) => u.type === 'tool-spindle');
  const up = tur.filter((u) => u.tier === 'upper');
  const lo = tur.filter((u) => u.tier === 'lower');
  if (ts.length) {
    const tsEn = n(ts.length, 'B-axis tool spindle (ATC)', 'B-axis tool spindles (ATC)');
    const tsJa = `B軸工具主軸（ATC）${ts.length}台`;
    if (!tur.length) return L(`${tsEn}; no turret`, `${tsJa}、タレットなし`);
    return L(`${tsEn} + ${lo.length === 1 ? '1 lower turret' : `${lo.length} lower turrets (left and right)`}`, `${tsJa}＋${lo.length === 1 ? '下タレット1台' : `下タレット${lo.length}台（左右）`}`);
  }
  let where;
  if (tur.some((u) => u.type === 'fixed-turret') && up.length === 1 && lo.length === 1) where = L(' (upper turret + fixed lower turret that only indexes)', '（上タレット＋割出しのみの固定式下タレット）');
  else if (tur.some((u) => u.type === 'b-turret') && up.length === 1 && lo.length === 1) where = L(' (swiveling B-axis upper turret + lower turret)', '（上：B軸旋回タレット、下：タレット）');
  else if (up.length && lo.length) where = up.length === 1 && lo.length === 1 ? L(' (upper and lower)', '（上・下）') : L(` (${up.length} upper, ${lo.length} lower)`, `（上${up.length}台・下${lo.length}台）`);
  else if (up.length) where = up.length === 1 ? L(' (upper)', '（上）') : L(` (${up.length} upper: left and right)`, `（上に${up.length}台、左右）`);
  else where = lo.length === 1 ? L(' (lower)', '（下）') : L(` (${lo.length} lower: left and right)`, `（下に${lo.length}台、左右）`);
  return L(n(tur.length, 'turret', 'turrets') + where.en, `タレット${tur.length}台${where.ja}`);
}

/** "Upper right turret (CH1: X, Y, Z) + lower left turret (CH2: X, Y, Z); opposed left and right spindles". */
function layoutText(cfg) {
  const parts = cfg.units.map((u) => {
    const side = SIDE_SHORT[u.slot];
    const what = u.type === 'tool-spindle' ? L('B-axis tool spindle (ATC)', 'B軸工具主軸（ATC）') : u.type === 'b-turret' ? L('swiveling B-axis turret', 'B軸旋回タレット') : u.type === 'fixed-turret' ? L('fixed turret (indexes only)', '固定タレット（割出しのみ）') : L('turret', 'タレット');
    const axes = u.axes.length ? L(`${u.ch ? u.ch + ': ' : ''}${AX(u.axes, u.optionalAxes ?? [], 'en')}`, `${u.ch ? u.ch + '：' : ''}${AX(u.axes, u.optionalAxes ?? [], 'ja')}`) : L('no axes', '軸なし');
    return L(`${TIER[u.tier].en.toLowerCase()}${side.en ? ' ' + side.en : ''} ${what.en} (${axes.en})`, `${TIER[u.tier].ja}${side.ja}の${what.ja}（${axes.ja}）`);
  });
  const r = cfg.right;
  const xl = r.xLabel ?? 'X3';
  const right =
    r.spindle === 'opposed'
      ? L(`opposed left and right spindles${r.x3 ? ` (the right spindle moves in X: ${xl}${r.x3 === 'op' ? ', option' : ''})` : ''}`, `対向2スピンドル${r.x3 ? `（R側主軸にX軸：${xl}${r.x3 === 'op' ? '、オプション' : ''}）` : ''}`)
      : r.spindle === 'sub'
        ? L(`main spindle + sub spindle${r.x3 ? ` moving in X and Z (${xl}/${r.zLabel ?? 'B'})` : ''}`, `主軸＋${r.x3 ? `X・Z軸付きのR側主軸（${xl}/${r.zLabel ?? 'B'}）` : '又兵衛（R側主軸）'}`)
        : r.tailstock
          ? L(`main spindle only, with a tailstock${r.tailstock === 'op' ? ' (option)' : ''}`, `主軸のみ、テールストック${r.tailstock === 'op' ? '（オプション）' : '付き'}`)
          : L('main spindle only', '主軸のみ');
  const first = parts.map((p) => p.en).join(' + ');
  return L(`${first[0].toUpperCase()}${first.slice(1)}; ${right.en}`, `${parts.map((p) => p.ja).join('＋')}、${right.ja}`);
}

function spindleText(cfg) {
  const r = cfg.right;
  const xl = r.xLabel ?? 'X3';
  if (r.spindle === 'opposed')
    return L(`2: opposed left and right spindles${r.x3 ? `; the right spindle also moves in X (${xl}${r.x3 === 'op' ? ', option' : ''})` : ''}`, `2（対向2スピンドル：L側主軸とR側主軸${r.x3 ? `。R側主軸はX方向にも移動（${xl}${r.x3 === 'op' ? '、オプション' : ''}）` : ''}）`);
  if (r.spindle === 'sub')
    return r.x3
      ? L(`2: main spindle + sub spindle that moves in X and Z (${xl}/${r.zLabel ?? 'B'}), ${r.x3 === 'std' ? 'standard' : 'X option'}`, `2（主軸＋X・Z方向に移動するR側主軸（${xl}/${r.zLabel ?? 'B'}）、${r.x3 === 'std' ? '標準' : 'Xはオプション'}）`)
      : L('2: main spindle + sub spindle (MATA-BEI)', '2（主軸＋又兵衛（R側主軸））');
  return L('1: main spindle only', '1（主軸のみ）');
}

// Where a fact rests on a reading of the sources, the remark says which (never a conclusion of our own).
function remarkFor(model, id) {
  const m = nameOf(model);
  const succ = /V$/.test(m) && ['WY-150V', 'NTY3-100V', 'NTY3-150V'].includes(m);
  switch (id) {
    case 'wy-sides':
      return m === 'WY-250L'
        ? L('Upper turret on the left and lower turret on the right, as on the WT machines (Options Guide Ver.4.0, parts catcher drawings).', '上タレットが左、下タレットが右で、WTと同じ（オプション説明書 Ver.4.0、パーツキャッチャの配置図）。')
        : cat2(
            L('Sides from the Options Guide Ver.4.0 (parts catcher drawings, drill-breakage table: lower turret on the L spindle; home-mark table: R-upper and L-lower on WY-100II / WY-150) and the catalog pictograms.', '左右はオプション説明書 Ver.4.0（パーツキャッチャの配置図、ドリル破損検知の表：下タレットはL側、原点合いマークの表：WY-100II／WY-150はR側アッパー・L側ロア）とカタログのピクトグラムによる。'),
            succ ? L('The Options Guide lists the WY-150; the WY-150V is taken to keep its layout.', 'オプション説明書の記載はWY-150。WY-150Vはその配置を引き継ぐものとしている。') : null,
          );
    case 'nty3-sides':
      return cat2(
        L('Lower-turret side from the Options Guide Ver.4.0 (drawings and home-mark table: L-lower on NTY3-100 / 150, R-lower on NTY3-250).', '下タレットの左右はオプション説明書 Ver.4.0（配置図と原点合いマークの表：NTY3-100／150はL側ロア、NTY3-250はR側ロア）による。'),
        succ ? L('The V model is taken to keep the layout of the machine it replaces.', 'V機は前機種の配置を引き継ぐものとしている。') : null,
      );
    case 'mx-100-side':
      return L('General Catalog E0701 marks the MX-100 "TL: L-lower turret". An older Options Guide sketch shows it on the right; the newer catalog is followed.', '総合カタログ E0701 ではMX-100に「TL：L側下タレット」の表示。古いオプション説明書の図では右側だが、新しいカタログに従う。');
    case 'tw-30':
      return L('The General Catalog gives only the RZ-axis stroke, not the axes of each turret: check the TW-30 catalog before quoting the axes.', '総合カタログにはRZ軸のストロークのみで、タレットごとの軸は記載がない。軸を伝える前にTW-30のカタログで確認してください。');
    case 'sc100x2':
      return L('Catalog: upper dodecagonal turret / 24 and lower special design turret / 9; the lower turret indexes but does not move. The product page gives X and Z on the sub spindle as standard.', 'カタログ：上部は12角タレット（24本）、下部は専用設計タレット（9本）。下タレットは割出しのみで移動しない。製品ページではR側主軸のX・Zが標準。');
    case 'jx-250':
      return L('The catalog shows the left lower turret as an option; Methods lists "L/R twin turret with Y axis (op. L turret)". JX-250S / JX-250W name the two specs.', 'カタログではL側下タレットはオプション。Methods社の資料に「L/R twin turret with Y axis (op. L turret)」。JX-250S／JX-250Wは2つの仕様の呼び名。');
    case 'wt-150v':
      return L('The product page and the July 2026 release list three specs (turning, milling, milling + upper Y) without naming one as standard.', '製品ページと2026年7月のリリースは3仕様（旋削専用、ミーリング、上タレットY軸付きミーリング）を挙げ、どれが標準かは示していない。');
    case 'catalog-replaced':
      return L('The catalog pages cited are those of the NTY3-150, which this machine replaces.', '参照しているカタログのページは、前機種NTY3-150のものです。');
    case 'single-y':
      return L('General Catalog E0701: Y is marked (op.) on the SC-450L, and note 10 says Y can be chosen with the SC-200II milling spec.', '総合カタログ E0701：SC-450Lには「(op.)」の表記、注記10にSC-200IIのミーリング仕様でY軸の有無を選べるとある。');
    case 'wy-250':
      return L('Catalog: WY-250L Y1 ±50 / Y2 −50, +20 mm, so the lower turret has Y.', 'カタログ：WY-250LはY1 ±50／Y2 −50、+20mm。下タレットにもY軸がある。');
    case 'rx-50':
      return L('The October 2026 release and the product page do not say whether the right spindle moves in X.', '2026年10月のリリースと製品ページには、R側主軸がX方向に動くかの記載がない。');
    default:
      return null;
  }
}

// ---- rows ------------------------------------------------------------------------------------
// one generated fact: { m, e, g, i, o, v, u, r, src: {d, p} | {en: {d,p}, ja: {d,p}}, s }
const facts = [];
const cat = (counter) => (name) => (counter[name] = (counter[name] ?? 0) + 1);
const perCat = {};
const count = cat(perCat);

function configRows(model, cfg) {
  const m = nameOf(model);
  const e = model.configs.length > 1 ? cfg.label.en : '';
  const src = layoutSource(model, cfg);
  const has = (id) => (model.calls ?? []).includes(id);
  const rem = (id) => (has(id) ? remarkFor(model, id) : null);
  const add = (kind, i, v, r = null, o = null, s = src) => {
    facts.push({ m, e, g: GROUP, i, o, v, u: null, r, src: s, st: 'cat' });
    count(kind);
  };

  add('layout', L('Layout', '構成の概要'), layoutText(cfg), cat2(cfg.note, cfg.optional ? L('This spec is an option or an alternative spec.', 'この仕様はオプションまたは別仕様です。') : null, rem('sc100x2'), rem('jx-250'), rem('wt-150v'), has('catalog-replaced') && src.d === 'E0701' ? remarkFor(model, 'catalog-replaced') : null));
  add('turrets', L('Number of turrets / tool units', 'タレット・工具ユニットの数'), countText(cfg.units));
  const sideRem = cat2(rem('wy-sides'), rem('nty3-sides'), rem('mx-100-side'));
  for (const u of cfg.units) {
    const name = unitName(u, cfg.units);
    const r = cat2(sideRem && u.slot !== 'center' ? sideRem : null, u.type !== 'fixed-turret' ? rem('tw-30') : null, u.note ?? null);
    const b = u.type === 'b-turret' ? L(' + B (swivel, B1)', '＋B（旋回、B1）') : u.type === 'tool-spindle' ? L(' + B (swivel)', '＋B（旋回）') : L('', '');
    add('unit', name, SIDE[u.slot], r, L('Position', '位置'));
    add('unit', name, TYPE[u.type], r, L('Type', '形式'));
    add('unit', name, u.ch ? L(u.ch, u.ch) : L('None (no axes of its own)', 'なし（軸を持たない）'), r, L('Channel', '系統'));
    add('unit', name, u.axes.length ? L(AX(u.axes, u.optionalAxes ?? [], 'en') + b.en, AX(u.axes, u.optionalAxes ?? [], 'ja') + b.ja) : L('None (indexes only)', 'なし（割出しのみ）'), r, L('Axes', '軸'));
  }

  const others = model.configs.filter((c) => c !== cfg);
  const subElsewhere = cfg.right.spindle === 'none' ? others.find((c) => c.right.spindle !== 'none') : null;
  add(
    'spindles',
    L('Number of spindles', '主軸数'),
    spindleText(cfg),
    subElsewhere
      ? cfg.right.tailstock === 'std'
        ? L(`The tailstock takes the place of the right spindle; the ${specOf(subElsewhere.label).en} has the right spindle.`, `テールストックがR側主軸の代わりに付きます（${specOf(subElsewhere.label).ja}ではR側主軸付き）。`)
        : L(`A sub spindle is available instead: see the ${specOf(subElsewhere.label).en}.`, `代わりに又兵衛（R側主軸）付きの仕様もあります（${specOf(subElsewhere.label).ja}）。`)
      : null,
  );

  const chs = [...new Set(cfg.units.map((u) => u.ch).filter(Boolean))].sort();
  add('channels', L('Number of channels (control paths)', '系統数'), L(`${chs.length} (${chs.join(', ')})`, `${chs.length}系統（${chs.join('・')}）`), L('Counted from the control channels of the tool units.', '工具ユニットの制御系統から数えています。'));

  const anyY = cfg.units.some((u) => u.axes.includes('Y') || (u.optionalAxes ?? []).includes('Y'));
  const yParts = cfg.units.map((u) => {
    const nm = unitName(u, cfg.units);
    const h = u.axes.includes('Y') ? L('standard', '標準') : (u.optionalAxes ?? []).includes('Y') ? L('option', 'オプション') : L('none', 'なし');
    return L(`${nm.en}: ${h.en}`, `${nm.ja}：${h.ja}`);
  });
  const optY = cfg.units.some((u) => (u.optionalAxes ?? []).includes('Y'));
  add('y', L('Y axis', 'Y軸'), anyY ? L(yParts.map((p) => p.en).join('; '), yParts.map((p) => p.ja).join('、')) : L('None (no unit has a Y axis)', 'なし（Y軸を持つユニットはない）'), cat2(optY ? rem('single-y') : null, rem('wy-250')));

  if (cfg.right.spindle !== 'none') {
    const who = cfg.right.spindle === 'sub' ? L('Sub spindle', 'R側主軸（又兵衛）') : L('Right spindle', 'R側主軸');
    const lbl = cfg.right.xLabel ?? 'X3';
    const v = cfg.right.x3 === 'std' ? L('Standard', '標準') : cfg.right.x3 === 'op' ? L('Option', 'オプション') : has('rx-50') ? L('Not stated in the sources', '資料に記載なし') : L('None (the right spindle does not move in X)', 'なし（R側主軸はX方向に移動しない）');
    add('x3', L(`${who.en} X travel (${lbl})`, `${who.ja}のX軸移動（${lbl}）`), v, rem('rx-50') ?? (cfg.right.xLabel ? L(`The catalog calls this axis ${lbl}.`, `カタログ表記は${lbl}。`) : null));
  }

  // Tailstock: on this spec, with its type
  const ts = (model.options ?? []).find((o) => o.tailstock);
  const tsType = ts ? L(ts.name.en.replace(/^Tailstock:\s*/, ''), ts.name.ja.replace(/テールストック$/, '')) : null;
  const tsNote = ts?.note && !model.configs.some((c) => c.alias && ts.note.en.includes(c.alias)) ? L(` (${ts.note.en})`, `（${ts.note.ja}）`) : L('', '');
  let tv;
  let tr = null;
  if (cfg.right.tailstock) {
    const lv = cfg.right.tailstock === 'std' ? L('Standard', '標準') : L('Option', 'オプション');
    tv = tsType ? L(`${lv.en}: ${tsType.en}${tsNote.en}`, `${lv.ja}：${tsType.ja}テールストック${tsNote.ja}`) : lv;
  } else {
    const elsewhere = others.find((c) => c.right.tailstock);
    tv = elsewhere ? L(`None on this spec (the ${specOf(elsewhere.label).en} has ${elsewhere.right.tailstock === 'std' ? 'one' : 'one as an option'})`, `この仕様にはなし（${specOf(elsewhere.label).ja}で${elsewhere.right.tailstock === 'std' ? '搭載' : 'オプション'}）`) : L('None', 'なし');
    if (!elsewhere && citesGuide(model)) tr = L('No tailstock is listed for this machine in the Options Guide.', 'オプション説明書には、この機種のテールストックの記載がない。');
  }
  add('tailstock', L('Tailstock', '心押台（テールストック）'), tv, tr, null, tailstockSource(model, cfg));

  const bu = cfg.units.find((u) => u.type === 'tool-spindle') ?? cfg.units.find((u) => u.type === 'b-turret');
  add('b', L('B axis / ATC', 'B軸・ATC'), !bu ? L('None (no B axis, no ATC)', 'なし（B軸・ATCなし）') : bu.type === 'tool-spindle' ? L('B-axis tool spindle with ATC (standard)', 'ATC付きB軸工具主軸（標準）') : L('Swiveling B-axis upper turret (B1); no ATC', 'B軸で旋回する上タレット（B1）、ATCなし'));
}

// ---- Options Guide: tailstock types and parts catchers, per machine -------------------------------
const SPOT = {
  'lower-left': L('under the left spindle', 'L側主軸の下'),
  'lower-right': L('under the right spindle', 'R側主軸の下'),
  'upper-right': L('over the right spindle', 'R側主軸の上'),
  'turret-left': L('on the lower-left turret', 'L側の下タレットに取付け'),
  'turret-right': L('on the lower-right turret', 'R側の下タレットに取付け'),
  'upper-turret': L('on the B-axis upper turret', 'B軸の上タレットに取付け'),
  'tool-spindle': L('held by the tool spindle', '工具主軸が把持'),
};
const KIND = {
  PCA: L('drop type', '自然落下式'),
  PCG: L('gripper type, in-machine conveyor', 'ハンドタイプ、機内コンベア'),
  PCT: L('bucket on a turret station', 'タレットのステーションに取付けたバケット'),
  TG: L('turret gripper', 'タレットハンド'),
  TSG: L('gripper picked up by the tool spindle from the ATC', '工具主軸がATCから取り出すハンド'),
  REM: L('bar remnant unloading', 'バー残材の排出'),
};
function guideRows(model) {
  const m = nameOf(model);
  // tailstock types: the machines the Options Guide (or, where noted, the catalog) lists for each type
  const types = TAILSTOCK_TYPES.filter((t) => {
    const list = (typeof t.models === 'string' ? t.models : t.models.en).split(/,\s*/).map((x) => x.replace(/\s*\(.*\)$/, '').trim());
    return list.includes(m) || list.includes(plain(model.plainName)) || (model.aliases ?? []).some((a) => list.includes(a));
  });
  if (types.length) {
    const std = types.map((t) => {
      const list = typeof t.models === 'string' ? t.models : t.models.en;
      const isStd = new RegExp(`${m.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} \\(std\\.\\)`).test(list);
      return L(`${t.name.en}${isStd ? ' (standard)' : ''}`, `${t.name.ja}${isStd ? '（標準）' : ''}`);
    });
    const fromCatalog = types.every((t) => /catalog/.test(typeof t.models === 'string' ? t.models : t.models.en));
    facts.push({ m, e: '', g: GROUP, i: L('Tailstock types', 'テールストックの種類'), o: null, v: L(std.map((x) => x.en).join('; '), std.map((x) => x.ja).join('、')), u: null, r: L(types.map((t) => `${t.name.en}: ${t.what.en}`).join(' '), types.map((t) => `${t.name.ja}：${t.what.ja}`).join('')), src: fromCatalog ? layoutSource(model) : tailstockSource(model), st: 'cat' });
    count('tailstock types');
  }
  const set = CATCHERS[model.id];
  if (set) {
    const borrowed = set.predecessor ? L(`Per the Options Guide entry for ${set.guideName}.`, `オプション説明書の${set.guideName}の記載による。`) : null;
    for (const c of set.items) {
      const info = CATCHER_INFO[c.kind];
      const lv = c.std ? L('Standard', '標準') : L('Option', 'オプション');
      // a note that only repeats where it sits is left out ("Uses the lower-left turret")
      const ne = (c.note?.en ?? '').replace(/^(Uses|On) the (lower-(left|right)|right lower) turret,?\s*/, '');
      const nj = (c.note?.ja ?? '').replace(/^[LR]側の下タレット(を使用|に取付け)/, '').replace(/^（(.*)）$/, '$1');
      const v = L(`${lv.en}: ${KIND[c.kind].en}, ${SPOT[c.spot].en}${ne ? ` (${ne})` : ''}`, `${lv.ja}：${KIND[c.kind].ja}、${SPOT[c.spot].ja}${nj ? `（${nj}）` : ''}`);
      facts.push({ m, e: '', g: GROUP, i: L('Parts catchers', 'パーツキャッチャ'), o: info.name, v, u: null, r: borrowed, src: { d: GUIDE_DOC, p: 'Parts catchers' }, st: 'cat' });
      count('parts catchers');
    }
  }
}

// ---- catalog sizes, only for machines with no manual spec table ---------------------------------
function sizeRows(model) {
  const m = nameOf(model);
  const s = SPECS[model.id];
  if (!s || manualModels.has(m)) return;
  let src = layoutSource(model);
  if (s.src === 'web') {
    const d = model.sources.find((x) => x.url && /methods|mtdcnc/i.test(x.url + x.label.en));
    if (!d) return;
    src = webSrc(d);
  } else if (src.d !== 'E0701') return;
  const add = (i, v, u, o = null, r = null) => {
    facts.push({ m, e: '', g: CAT_GROUP, i, o, v, u, r, src, st: 'cat' });
    count('catalog sizes');
  };
  const mm = L('mm', 'mm');
  if (s.maxDia !== null) add(L('Max. turning diameter', '最大加工径'), L(String(s.maxDia), String(s.maxDia)), mm, null, s.maxDiaNote ? L(s.maxDiaNote, s.maxDiaNote.replace('tool spindle', '工具主軸').replace('lower turret', '下タレット')) : null);
  if (s.maxLen !== null) add(L('Max. turning length', '最大加工長さ'), L(String(s.maxLen), String(s.maxLen)), mm);
  if (s.bar !== null) {
    add(L('Bar capacity', '棒材作業能力'), L(String(s.bar), String(s.bar)), mm, L('Standard', '標準'));
    if (s.barOp) add(L('Bar capacity', '棒材作業能力'), L(String(s.barOp), String(s.barOp)), mm, L('Option', 'オプション'));
  }
  if (s.chuck) {
    const v = s.chuck.replace(/["″”]/g, '').replace(/\s+/g, ' ');
    add(L('Chuck size', 'チャックサイズ'), L(v, v), L('inch', 'インチ'));
  }
}

// ---- derived from the manual rows: live tooling, total tool stations ------------------------------
const flat = (s) => s.normalize('NFKC').replace(/\s+/g, '').toLowerCase();
const ROTARY = /rotary|回転工具|milling|ミーリング|driven/;
const STATION_EN = /^(no\.oftoolstations|numberoftoolstations|numbertoolmountingpositions|numberoftoolmountingpositions)$/;
const STATION_JA = /^工具取り?付け?本数$/;
function tiersIn(g) {
  const t = flat(g).replace(/([a-z])-([a-z])/g, '$1$2'); // "up- per" (a PDF line break)
  const out = new Set();
  if (/upper|上/.test(t)) out.add('upper');
  if (/lower|下/.test(t)) out.add('lower');
  if (/\(l\/rturret\)|l\/rturret/.test(t)) out.add('lr');
  return out;
}
/** Manual rows of one language: the first edition and document that has them. */
function firstDocRows(rows) {
  const byDoc = new Map();
  for (const r of rows) byDoc.set(`${r.e}|${r.d}`, [...(byDoc.get(`${r.e}|${r.d}`) ?? []), r]);
  return [...byDoc.values()];
}
function derivedRows(model) {
  const m = nameOf(model);
  if (!manualModels.has(m)) return;
  const cfg = model.configs[0];
  const turrets = cfg.units.filter(isTurret);
  const mine = manual.filter((r) => r.m === m);
  const docOf = { en: null, ja: null };
  const srcFor = (lang, rows) => ({ d: rows[0].d, p: [...new Set(rows.map((r) => r.p))].join(', ') });

  // live tooling: the manual's rotary-tool rows and the turrets their heading names
  const live = {};
  for (const lang of ['en', 'ja']) {
    for (const rows of firstDocRows(mine.filter((r) => r.l === lang && ROTARY.test(`${r.g} ${r.i}`.toLowerCase()) && !/c-axis|c軸/i.test(r.g)))) {
      const groups = [...new Set(rows.map((r) => r.g))].filter((g) => ROTARY.test(g.toLowerCase()));
      if (!groups.length) continue;
      const tiers = new Set(groups.flatMap((g) => [...tiersIn(g)]));
      const opt = groups.some((g) => /\(op|option|オプション/i.test(g));
      let units;
      if (tiers.has('lr')) units = turrets.filter((u) => u.slot === 'left' || u.slot === 'right');
      else if (tiers.size) {
        units = turrets.filter((u) => tiers.has(u.tier));
        // "(upper/lower turret)" on a machine with two upper turrets does not say whether both have it
        if ([...tiers].some((t) => turrets.filter((u) => u.tier === t).length > 1)) units = [];
      }
      else units = turrets.length === 1 ? turrets : [];
      if (!units.length || units.some((u) => u.type === 'fixed-turret')) continue;
      live[lang] = { units, opt, rows: rows.filter((r) => groups.includes(r.g)) };
      break;
    }
  }
  const lv = live.en ?? live.ja;
  if (lv && (!live.en || !live.ja || (live.en.units.length === live.ja.units.length && live.en.opt === live.ja.opt))) {
    const names = lv.units.map((u) => unitName(u, cfg.units));
    const lvl = lv.opt ? L('Option', 'オプション') : L('Yes', 'あり');
    facts.push({
      m, e: '', g: GROUP, i: L('Live tooling (rotary tools)', '回転工具（ミーリング）'), o: null,
      v: L(`${lvl.en}: ${names.map((x) => lowerFirst(x.en)).join(names.length > 2 ? ', ' : ' and ').replace(/, ([^,]*)$/, ' and $1')}`, `${lvl.ja}：${names.map((x) => x.ja).join('・')}`), u: null,
      r: L('From the rotary tool spindle rows of the spec table cited, matched to the turrets of the machine layout.', '記載の仕様表の回転工具主軸の行を、機械構成のタレットに対応させたもの。'),
      src: { en: srcFor('en', (live.en ?? live.ja).rows), ja: srcFor('ja', (live.ja ?? live.en).rows) }, st: 'dv',
    });
    count('live tooling (derived)');
  }

  // total tool stations: every turret's count in its own row, a plain number, the same in every edition
  if (turrets.length < 2) return;
  const totals = {};
  for (const lang of ['en', 'ja']) {
    const sets = firstDocRows(mine.filter((r) => r.l === lang && (lang === 'en' ? STATION_EN : STATION_JA).test(flat(r.i).replace(/-/g, '')) && !ROTARY.test(r.g.toLowerCase())));
    const results = [];
    for (const rows of sets) {
      const per = [];
      let ok = true;
      for (const u of turrets) {
        const want = u.type === 'fixed-turret' || turrets.filter((x) => x.tier === u.tier).length === 1 ? (g) => tiersIn(g).has(u.tier) && tiersIn(g).size === 1 : (g) => new RegExp(`^${u.slot === 'left' ? 'l' : 'r'}turret`).test(flat(g));
        const hit = rows.filter((r) => want(r.g));
        if (hit.length !== 1 || !/^\d+$/.test(hit[0].v.trim())) { ok = false; break; }
        per.push([u, hit[0]]);
      }
      if (ok) results.push(per);
    }
    if (!results.length) continue;
    const sums = new Set(results.map((p) => p.reduce((a, [, r]) => a + Number(r.v), 0)));
    if (sums.size !== 1) continue; // editions disagree: no total
    totals[lang] = results[0];
  }
  const tp = totals.en ?? totals.ja;
  if (!tp) return;
  if (totals.en && totals.ja && totals.en.reduce((a, [, r]) => a + Number(r.v), 0) !== totals.ja.reduce((a, [, r]) => a + Number(r.v), 0)) return;
  const sum = tp.reduce((a, [, r]) => a + Number(r.v), 0);
  const parts = tp.map(([u, r]) => { const nm = unitName(u, cfg.units); return L(`${lowerFirst(nm.en)} ${r.v}`, `${nm.ja} ${r.v}`); });
  facts.push({
    m, e: '', g: GROUP, i: L('Total tool stations (all turrets)', '工具取付本数の合計（全タレット）'), o: null,
    v: L(`${sum} (${parts.map((x) => x.en).join(' + ')})`, `${sum}（${parts.map((x) => x.ja).join('＋')}）`), u: null,
    r: L('Sum of the tool station rows of each turret in the spec table cited (an ATC magazine, if any, is not included).', '記載の仕様表の各タレットの工具取付本数の合計（ATCマガジンは含まない）。'),
    src: { en: srcFor('en', (totals.en ?? totals.ja).map(([, r]) => r)), ja: srcFor('ja', (totals.ja ?? totals.en).map(([, r]) => r)) }, st: 'dv',
  });
  count('total tool stations (derived)');
  void docOf;
}

for (const model of MODELS) {
  for (const cfg of model.configs) configRows(model, cfg);
  guideRows(model);
  derivedRows(model);
  sizeRows(model);
}

// ---- records: en + ja pairs ------------------------------------------------------------------------
const recs = [];
let next = ID_BASE;
const idOf = (k) => `R${String(k).padStart(5, '0')}`;
const perMachine = {};
for (const f of facts) {
  const s = (lang) => (f.src.d ? f.src : f.src[lang]);
  const mk = (lang) => ({ id: idOf(next++), m: f.m, e: f.e, l: lang, g: f.g[lang], i: f.i[lang], o: f.o?.[lang] ?? '', v: f.v[lang], u: f.u?.[lang] ?? '', r: f.r?.[lang] ?? '', d: s(lang).d, p: s(lang).p, s: f.st });
  const en = mk('en');
  const ja = mk('ja');
  en.pair = ja.id;
  ja.pair = en.id;
  en.x = `${ja.i} = ${ja.v} (${ja.d} p.${ja.p})`;
  ja.x = `${en.i} = ${en.v} (${en.d} p.${en.p})`;
  recs.push(en, ja);
  perMachine[f.m] = (perMachine[f.m] ?? 0) + 2;
}
for (const r of recs) {
  for (const k of ['v', 'i', 'o']) if (/ = /.test(r[k])) throw new Error(`" = " in ${r.id} ${k}: it would break the other-manual text`);
  if (/learning center|ラーニングセンター/i.test(Object.values(r).join(' '))) throw new Error(`${r.id} names the layout data's own site`);
  if (/\s/.test(r.d)) throw new Error(`${r.id}: a document number has no spaces`);
}

writeFileSync(join(priv, 'configRows.json'), JSON.stringify(recs, null, 1));
console.log(`${recs.length} generated rows (${recs.length / 2} en/ja pairs) for ${Object.keys(perMachine).length} machines`);
console.log('By kind (pairs):', JSON.stringify(perCat));
for (const [m, k] of Object.entries(perMachine)) console.log(`  ${m.padEnd(10)} ${k}`);

if (WRITE) {
  if (!existsSync(backupPath)) copyFileSync(tablePath, backupPath);
  if (Math.max(...manual.map((r) => Number(r.id.slice(1)))) >= ID_BASE) throw new Error(`manual row IDs reach R${ID_BASE}`);
  const all = [...manual, ...recs];
  const cols = SHEET_COLS.map((c) => c.key);
  writeFileSync(tablePath, JSON.stringify({ ...table, cols, rows: all.map((r) => cols.map((c) => r[c] ?? '')) }));
  console.log(`specTable.json: ${manual.length} manual rows + ${recs.length} generated rows = ${all.length} (backup: specTable.before-config.json)`);
}
