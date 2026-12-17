import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { MODELS } from '../data/models';
import { learningCenterPage } from '../data/specSite';
import { SPECS } from '../data/specs';
import { t } from '../i18n';
import {
  CHAPTER_CONCEPT_IDS, decode, docKind, isCfgRow, isGenerated, isNcConcept, makeAsk, makeDetector, SpecIndex, stripModel,
  type Answer, type AskOptions, type ColumnLabels, type Concept, type CrossEntry, type Hit, type SpecData, type SpecRow, type Variant,
} from '../lib/specSearch';
import { fetchSpecs, specsGeneration } from '../lib/specData';
import { mark } from '../lib/storage';
import SpecLogin from '../components/SpecLogin';
import { docLabel, docShort, pageCell, pageRef, srcShort } from './specSources';
import { commonRemark, figures, footnoteMarks, formatValue, imperialMismatch, labelCase, optionLines, questionLang, sameFigures, shownLabels, tidy, type Line, type Seg } from './specFormat';

// ---------------------------------------------------------------------------
// Data: private. Fetched from the site's Worker after the shared password (see lib/specData),
// when the search or the Machines page first opens, then kept for the visit.
export interface Engine {
  data: SpecData;
  index: SpecIndex;
  ask: (q: string, opts?: AskOptions | number) => Answer;
  siteIdOf: (model: string) => string | undefined;
}
type Gate = { kind: 'loading' } | { kind: 'ready'; e: Engine } | { kind: 'login' } | { kind: 'empty' } | { kind: 'no-api' } | { kind: 'error' };
let engine: Promise<Gate> | null = null;
let engineGen = -1;
function loadEngine(): Promise<Gate> {
  if (engineGen !== specsGeneration()) {
    engine = null;
    engineGen = specsGeneration();
  }
  engine ??= fetchSpecs().then((load): Gate => {
    if (load.state !== 'ok') {
      engine = null; // try again next time (e.g. after logging in)
      return load.state === 'error' ? { kind: 'error' } : { kind: load.state };
    }
    const data = decode(load.data as never);
    const index = new SpecIndex(data.rows);
    learnUnits(data.rows);
    glossOf = (r) => index.otherLabel(r);
    colLabelsOf = (rows) => index.columnLabels(rows);
    const tableOfSite = Object.fromEntries(Object.entries(data.site).map(([name, id]) => [id, name]));
    const site = MODELS.map((m) => ({ name: m.name, table: tableOfSite[m.id] ?? null }));
    return { kind: 'ready', e: { data, index, ask: makeAsk(index, makeDetector(index.models, site)), siteIdOf: (model: string) => data.site[model] } };
  });
  return engine;
}

// A row with no unit, whose same item in another manual of the same machine gives the same figures with a unit:
// that unit, so the big number is never bare.
const unitKey = (r: SpecRow) => [r.model, r.lang, r.item.replace(/\s+/g, ''), figures(r.value)].join('|');
let borrowed = new Map<string, string>();
function learnUnits(rows: SpecRow[]) {
  borrowed = new Map();
  for (const r of rows) if (r.unit.trim() && /\d/.test(r.value) && !borrowed.has(unitKey(r))) borrowed.set(unitKey(r), r.unit);
}
const unitOf = (r: SpecRow) => r.unit || (/\d/.test(r.value) ? (borrowed.get(unitKey(r)) ?? '') : '');
/** The row's label in the other language (its twin's, or the one other machines use), for a reader of the other language. */
let glossOf: (r: SpecRow) => string = () => '';

/** "Not equipped" / なし: the machine does not have this unit. */
const NONE = /^(not equipped|none|なし|無し|設定なし|装備なし)$/i;
const notEquipped = (hs: Hit[]) => hs.every((h) => h.rows.every((x) => NONE.test(tidy(x.value).trim())));

// ---------------------------------------------------------------------------
type Lang = 'en' | 'ja';
const OTHER = /^(.*) = (.*) \((\S+) p\.(.+)\)$/;
const parseOther = (o: string) => {
  const m = OTHER.exec(o);
  return m ? { item: m[1], value: m[2], doc: m[3], page: m[4] } : null;
};
/** "NTY³-100V" is written "NTY3-100V" in running text, as reps type it. */
const plainName = (s: string) => s.replace(/³/g, '3');

/** Edition labels as a reader says them; internal labels are hidden or mapped. */
function editionLabel(e: string): string {
  if (!e) return '';
  const known: Record<string, [string, string]> = {
    'operation manual table': ['Operation manual', '取扱説明書'],
    'Specification & Parameter book (newer)': ['Specification & Parameter book (newer)', '仕様・パラメータ説明書（新版）'],
    'sales brochure': ['Catalog', 'カタログ'],
    // This edition name is on a manual that covers the machine with and without the MATA-BEI sub spindle;
    // it says only "MATA-BEI", so it is shown as what the manual really covers.
    'sub spindle (MATA-BEI) spec': ['Standard and MATA-BEI sub spindle versions', '又兵衛なし・又兵衛付き 両仕様'],
    'standard / Y-axis spec': ['Standard / Y-axis spec', '標準／Y軸仕様'],
    // the specs of the machine configuration rows
    Standard: ['Standard', '標準'],
    'Tailstock spec': ['Tailstock spec', 'テールストック仕様'],
    'Sub spindle (op.)': ['Sub spindle (op.)', '又兵衛（op.）'],
    Milling: ['Milling', 'ミーリング仕様'],
    'Milling + upper Y': ['Milling + upper Y', '上タレットY軸付きミーリング仕様'],
    'Turning only': ['Turning only', '旋削専用仕様'],
    'JX-250S (1 lower turret)': ['JX-250S (1 lower turret)', 'JX-250S（下タレット1台）'],
    'JX-250W (2 lower turrets)': ['JX-250W (2 lower turrets)', 'JX-250W（下タレット2台）'],
    'R-spindle spec': ['R-spindle spec', 'R側主軸仕様'],
  };
  if (known[e]) return t(known[e][0], known[e][1]);
  const m = /^(.*) spec$/.exec(e);
  if (m) return t(m[1] + ' spec', m[1].replace(/Y-axis/g, 'Y軸').replace(/ \/ /g, '／') + '仕様');
  return e;
}

const hasNum = (v: string) => /\d/.test(v);
const uniq = (xs: string[]) => [...new Set(xs.filter(Boolean))];
/** Names for a row's unlabelled columns (the other manual's twin, the table's header line or bar row), set when the data loads. */
let colLabelsOf: (rows: SpecRow[]) => ColumnLabels | null = () => null;
const labelsFor = (rows: SpecRow[]) => shownLabels(colLabelsOf(rows), rows[0]?.lang ?? 'en');
/** A row's values as labelled lines, its unlabelled columns named where the manuals name them. */
const linesOf = (rows: SpecRow[]) => optionLines(rows, labelsFor(rows));

// ---------------------------------------------------------------------------
function Fmt({ segs }: { segs: Seg[] }) {
  return (
    <>
      {segs.map((s, i) =>
        s.k === 'v' ? <span key={i}>{s.t}</span> : <span key={i} className={s.k === 'u' ? 'spec-u' : 'spec-alt'}>{s.t}</span>,
      )}
    </>
  );
}
const segsOf = (r: SpecRow) => formatValue(tidy(r.value), unitOf(r));
const NC_GROUPS = ['NC specifications', 'NC装置仕様'];
const INSTALL_GROUPS = ['Installation conditions', '設置条件'];
const BLANK = () => t('blank in the manual', '取説では空欄');
function Cells({ cells }: { cells: SpecRow[] }) {
  if (!cells.length) return <span className="spec-blank">{BLANK()}</span>;
  return (
    <>
      {cells.map((c, j) => (
        <span key={j} className="spec-cell">
          <Fmt segs={segsOf(c)} />
        </span>
      ))}
    </>
  );
}
const textOf = (segs: Seg[]) => segs.map((s) => s.t).join('');
const plainText = (s: string) => s.replace(/ /g, ' ');

function lineText(l: Line): string {
  const v = l.cells.length ? l.cells.map((c) => textOf(segsOf(c))).join(' | ') : `(${BLANK()})`;
  return [l.label, v, l.cond && `(${l.cond})`].filter(Boolean).join(' ');
}
function hitText(h: Hit): string {
  return linesOf(h.rows).map(lineText).join('; ');
}

function Values({ rows }: { rows: SpecRow[] }) {
  const ls = linesOf(rows);
  if (ls.length === 1 && !ls[0].label && !ls[0].cond && ls[0].cells.length === 1) {
    const segs = segsOf(ls[0].cells[0]);
    return (
      <p className={`spec-big${textOf(segs).replace(/[\u3000-\u9fff\uff00-\uffef]/g, 'xx').length > 26 ? ' is-long' : ''}`}>
        <Fmt segs={segs} />
      </p>
    );
  }
  const labelled = ls.some((x) => x.label);
  return (
    <table className="spec-opts">
      <tbody>
        {ls.map((x, i) => (
          <tr key={i}>
            {labelled && <th scope="row">{x.label}</th>}
            <td>
              <Cells cells={x.cells} />
              {x.cond && <span className="spec-cond">{x.cond}</span>}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** Where the row comes from when it is not in the question's language. */
function langNote(r: SpecRow, machineHasOther: boolean) {
  if (isGenerated(r) || docKind(r.doc) === 'catalog') return t('From the catalog or the Options Guide, not a manual.', 'カタログまたはオプション説明書より（取説ではありません）。');
  if (!machineHasOther)
    return r.lang === 'en'
      ? t('Only the English manual is available for this machine.', 'この機種は英語版の取説のみ収録しています。')
      : t('Only the Japanese manual is available for this machine.', 'この機種は日本語版の取説のみ収録しています。');
  return r.lang === 'en'
    ? t('This row is only in the English manual.', 'この行は英語版の取説にのみあります。')
    : t('This row is only in the Japanese manual.', 'この行は日本語版の取説にのみあります。');
}

const conflictText = (r: SpecRow) => t(r.conflict, r.conflictJa || r.conflict);
const itemName = (r: SpecRow) => labelCase(tidy(r.item));
const groupName = (r: SpecRow) => labelCase(tidy(r.group));
/** Beside a label in the other language: the label the other manuals use for it, else the concept's name. */
const helper = (r: SpecRow, c: Concept | null) => {
  const ui = t<Lang>('en', 'ja');
  if (r.lang === ui) return '';
  const g = tidy(glossOf(r));
  if (g && g !== tidy(r.item)) return labelCase(g);
  return c ? t(c.en, c.ja) : '';
};
/** A gloss for list rows (other rows, choices): only the other manuals' label. */
const gloss = (r: SpecRow) => (r.lang === t<Lang>('en', 'ja') ? '' : labelCase(tidy(glossOf(r))));

function CopyButton({ text }: { text: string }) {
  const [done, setDone] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
    }
    setDone(true);
    window.setTimeout(() => setDone(false), 1600);
  };
  return (
    <button type="button" className="spec-copy" onClick={copy} title={text} aria-label={t(`Copy: ${text}`, `コピー：${text}`)}>
      {done ? t('Copied', 'コピーしました') : t('Copy', 'コピー')}
    </button>
  );
}

function copyLine(main: Hit[]): string {
  const r = main[0].rows[0];
  const ed = editionLabel(r.edition);
  const name = `${plainName(r.model)}${ed && (docKind(r.doc) !== 'catalog' || isGenerated(r)) ? ` (${ed})` : ''}`;
  const body =
    main.length === 1
      ? `${itemName(r)}${t(': ', '：')}${hitText(main[0])}`
      : main.map((h) => `${itemName(h.rows[0])}${t(': ', '：')}${hitText(h)}`).join(t('; ', '／'));
  const pages = uniq(main.map((h) => h.rows[0].page)).join(', ');
  const src = docKind(r.doc) === 'guide' || docKind(r.doc) === 'web' ? `${docLabel(r.doc)} ${pageRef(r.doc, r.page)}` : `${docShort(r.doc)} ${r.doc} p.${pages}`;
  return plainText(t(`${name} ${body} (${src})`, `${name} ${body}（${src}）`));
}

function SourceFooter({ hits, note }: { hits: Hit[]; note: string }) {
  const r = hits[0].rows[0];
  const pages = uniq(hits.map((h) => h.rows[0].page));
  const others = uniq(hits.flatMap((h) => h.rows.map((x) => x.other))).map(parseOther).filter((x): x is NonNullable<typeof x> => !!x);
  const o = others[0];
  // The other manual's values, when its figures differ and the data does not already flag a conflict
  const differs = hits.some((h) => h.rows.some((x) => {
    const p = parseOther(x.other);
    return p && !sameFigures(p.value, x.value);
  }));
  const conflict = hits.some((h) => h.rows.some((x) => x.conflict));
  const otherValues = uniq(others.filter((x) => hasNum(x.value)).map((x) => tidy(x.value))).join(' / ');
  const extra = uniq(hits.flatMap((h) => h.rows.map((x) => x.xs))).map(parseOther).filter((x): x is NonNullable<typeof x> => !!x && x.doc !== o?.doc && x.doc !== r.doc);
  const xsDocs = uniq(extra.map((x) => `${x.doc}|${x.page}`)).map((k) => k.split('|'));
  const kind = docKind(r.doc);
  const generated =
    r.ver === 'dv'
      ? t('Worked out from the manual rows on these pages (see the note)', 'これらのページの取説の行から算出（備考を参照）')
      : r.ver === 'cat'
        ? kind === 'guide'
          ? t('From the Options Guide (not a manual)', 'オプション説明書より（取説ではありません）')
          : kind === 'web'
            ? t('From a published spec page: maker, distributor or launch report (not a manual)', '公開されている仕様ページ（メーカー・販売店・発表記事）より（取説ではありません）')
            : t('From the catalog page (not a manual)', 'カタログのページより（取説ではありません）')
        : '';
  const checked = generated ? generated : r.ver === 'cf' ? '' : r.ver === 'ed' ? t(`Edited by Nakamura-Tome staff${r.updated ? ` on ${r.updated}` : ''}; not re-checked against the manual`, `中村留社内で編集${r.updated ? `（${r.updated}）` : ''}。取説とは未照合です`) : r.updated && r.note ? t(`Added or changed by Nakamura-Tome staff on ${r.updated}; the value was found on the manual page (PDF check)`, `中村留社内で追加・変更（${r.updated}）。取説PDFの該当ページで値を確認済み`) : docKind(r.doc) === 'catalog' ? t('Value checked against the catalog page', 'カタログのページと照合済み') : t('Value checked against the manual page', '取説のページと照合済み');
  return (
    <footer className="spec-src">
      <p>
        {docLabel(r.doc)} {kind === 'guide' || kind === 'web' ? pageRef(r.doc, r.page) : t(`${r.doc}, page ${pages.join(', ')}`, `${r.doc}、${pages.join('、')}ページ`)}
        {checked && (
          <>
            {' · '}
            <span className={`spec-checked${r.ver === 'ed' ? ' is-edited' : ''}`}>{checked}</span>
          </>
        )}
      </p>
      {o && !generated && (
        <p>
          {t(`Also in the ${docKind(o.doc) === 'ja' ? 'Japanese manual' : docKind(o.doc) === 'catalog' ? 'catalog' : 'English manual'}: `, `${docLabel(o.doc)}にも記載：`)}
          {pageRef(o.doc, o.page)}
          {differs && !conflict && otherValues && <span className="spec-src-val">{t(`, where it reads ${otherValues}`, `（記載値：${otherValues}）`)}</span>}
        </p>
      )}
      {xsDocs.length > 0 && (
        <p>
          {t('Also in: ', '他の記載：')}
          {xsDocs.map(([d, p]) => `${docLabel(d)} ${pageRef(d, p)}`).join(t('; ', '／'))}
        </p>
      )}
      {differs && !conflict && otherValues && !generated && (
        <p className="spec-langnote">{t('The other manual gives a different figure here. Check both pages before quoting.', 'もう一方の取説では値が異なります。引用前に両方のページをご確認ください。')}</p>
      )}
      {note && <p className="spec-langnote">{note}</p>}
    </footer>
  );
}

function AnswerCard({ a, siteId, note }: { a: Answer; siteId?: string; note: string }) {
  const main = a.main;
  const r = main[0].rows[0];
  const ed = editionLabel(r.edition);
  const conflicts = uniq(main.flatMap((h) => h.rows.map(conflictText)));
  const mismatch = main.some((h) => h.rows.some((x) => imperialMismatch(tidy(x.value), x.unit)));
  const help = helper(r, a.concept);
  const single = main.length === 1;
  const remark = single ? commonRemark(main[0].rows) : '';
  // a bare note number ("10)"): the note's text is on the manual page, so the card points there
  const marks = single ? footnoteMarks(main[0].rows) : [];
  const barCols = main.some((h) => colLabelsOf(h.rows)?.from === 'bar');
  const none = single && notEquipped(main);
  return (
    <article className={`card spec-card${conflicts.length ? ' is-conflict' : ''}`}>
      <p className="spec-machine">
        {siteId ? (
          <a href={learningCenterPage(siteId)} target="_blank" rel="noreferrer" title={t('Open its Learning Center page', 'ラーニングセンターの機種ページを開く')}>
            {r.model}
          </a>
        ) : (
          <span>{r.model}</span>
        )}
        {ed && (docKind(r.doc) !== 'catalog' || isGenerated(r)) && <span className="spec-edition">{ed}</span>}
        <CopyButton text={copyLine(main)} />
      </p>
      {a.notes?.map((n) => (
        <p key={n.en} className="spec-note spec-note-warn" role="note">
          {t(n.en, n.ja)}
        </p>
      ))}
      {single ? (
        <h2 className="spec-item">
          {r.group && (
            <>
              <span className="spec-item-grp">{groupName(r)}</span>
              <span className="spec-item-sep" aria-hidden="true">
                ›
              </span>
            </>
          )}
          <span className="spec-item-name">{itemName(r)}</span>
          {help && <span className="spec-item-help">（{help}）</span>}
        </h2>
      ) : (
        <h2 className="spec-item">
          <span className="spec-item-name">{a.concept ? t(a.concept.en[0].toUpperCase() + a.concept.en.slice(1), a.concept.ja) : itemName(r)}</span>
          {a.concept && main.every((h) => h.rows[0].item === r.item) && <span className="spec-item-help"> · {itemName(r)}</span>}
        </h2>
      )}
      {none ? (
        <p className="spec-big spec-none">
          {t(`Not equipped on the ${plainName(r.model)}`, `${plainName(r.model)} には装備されていません`)}
          <span className="spec-none-src">{t(`The manual reads “${tidy(r.value)}”.`, `取説の記載：「${tidy(r.value)}」`)}</span>
        </p>
      ) : single ? (
        <Values rows={main[0].rows} />
      ) : (
        <table className="spec-multi">
          <tbody>
            {main.map((h) => {
              const ls = linesOf(h.rows);
              return (
                <tr key={h.key}>
                  <th scope="row">
                    {main.some((x) => x.rows[0].group !== r.group) && <span className="spec-multi-grp">{groupName(h.rows[0])}</span>}
                    {itemName(h.rows[0])}
                    {gloss(h.rows[0]) && <span className="spec-gloss">{gloss(h.rows[0])}</span>}
                    {main.some((x) => x.rows[0].page !== r.page) && <span className="spec-multi-pg">p.{h.rows[0].page}</span>}
                  </th>
                  <td>
                    {ls.map((l, i) => (
                      <span key={i} className="spec-multi-line">
                        {l.label && <span className="spec-multi-lbl">{l.label}</span>}
                        <Cells cells={l.cells} />
                        {l.cond && <span className="spec-cond">{l.cond}</span>}
                      </span>
                    ))}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
      {conflicts.length > 0 && (
        <div className="spec-warn" role="note">
          <strong>{t('Check before quoting: the English and Japanese manuals disagree.', '引用前にご確認ください：英語版と日本語版の取説で値が異なります。')}</strong>
          {conflicts.map((c) => (
            <span key={c}>{c}</span>
          ))}
        </div>
      )}
      {mismatch && (
        <p className="spec-note spec-note-warn">
          {t(
            'The figure in brackets is not an exact conversion of the metric value (a nominal size or a misprint in the manual). Quote the metric value.',
            '括弧内の数値はメートル値の正確な換算ではありません（呼び寸法または取説の誤記）。メートル値を引用してください。',
          )}
        </p>
      )}
      {remark && (
        <p className="spec-note">
          <span className="spec-note-label">{t('Note', '備考')}</span>
          {remark}
        </p>
      )}
      {marks.length > 0 && (
        <p className="spec-note">
          <span className="spec-note-label">{t('Note', '備考')}</span>
          {t(
            `The manual marks this value with note ${marks.join(' ')}. Read that note in the manual's spec table before quoting.`,
            `取説ではこの値に注記 ${marks.join(' ')} が付いています。引用前に取説の仕様表の注記をご確認ください。`,
          )}
        </p>
      )}
      {barCols && (
        <p className="spec-note">
          {t(
            'The manual does not name these columns. The labels are the bar sizes its bar capacity row gives in the same columns.',
            '取説ではこの列に名前がありません。同じ表の棒材作業能力の行が同じ列に示す棒材径を列名として表示しています。',
          )}
        </p>
      )}
      {a.variants.length > 0 && <Variants variants={a.variants} />}
      {a.sameIn.length > 0 && (
        <p className="spec-note">{t(`Same value in: ${a.sameIn.map(editionLabel).join(', ')}`, `同じ値：${a.sameIn.map(editionLabel).join('、')}`)}</p>
      )}
      <SourceFooter hits={main} note={note} />
    </article>
  );
}

function Variants({ variants }: { variants: Variant[] }) {
  return (
    <section className="spec-variants">
      <h3>{t('Other editions of this machine give a different value', 'この機種の他の仕様の取説では値が異なります')}</h3>
      <ul>
        {variants.map((v) => (
          <li key={v.edition}>
            <span className="spec-variant-ed">{editionLabel(v.edition) || t('Standard', '標準')}</span>
            <span className="spec-variant-val">
              {v.hits.map((h) => (
                <span key={h.key} className="spec-multi-line">
                  {v.hits.length > 1 && <span className="spec-multi-lbl">{itemName(h.rows[0])}</span>}
                  {linesOf(h.rows).map((l, i) => (
                    <span key={i} className="spec-variant-line">
                      {l.label && <span className="spec-multi-lbl">{l.label}</span>}
                      <Cells cells={l.cells} />
                      {l.cond && <span className="spec-cond">{l.cond}</span>}
                    </span>
                  ))}
                </span>
              ))}
            </span>
            <span className="spec-variant-pg">{srcShort(v.hits[0].rows[0].doc, v.hits[0].rows[0].page)}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

function AlsoRow({ hit }: { hit: Hit }) {
  const r = hit.rows[0];
  const items = linesOf(hit.rows);
  return (
    <li className={r.conflict ? 'is-conflict' : undefined}>
      <div className="spec-also-name">
        <span className="spec-also-item">{itemName(r)}</span>
        {gloss(r) && <span className="spec-gloss">{gloss(r)}</span>}
        <span className="spec-also-grp">
          {editionLabel(r.edition) && `${editionLabel(r.edition)} › `}
          {groupName(r)}
        </span>
      </div>
      <div className="spec-also-val">
        {items.map((x, i) => (
          <span key={i} className="spec-also-line">
            {x.label && <span className="spec-also-lbl">{x.label}</span>}
            <Cells cells={x.cells} />
            {x.cond && <span className="spec-cond">{x.cond}</span>}
          </span>
        ))}
        {r.conflict && (
          <span className="spec-flag" title={conflictText(r)}>
            ⚠ {t('EN/JP differ', '日英で相違')}
          </span>
        )}
      </div>
      <span className="spec-also-pg">{srcShort(r.doc, r.page)}</span>
    </li>
  );
}

/** "Not sure which spec you mean": the top candidates as choices, never a confident card. */
function NotSure({ a, choose }: { a: Answer; choose: (h: Hit) => void }) {
  // The same spec with the same value from two manuals of the machine is one choice, not two.
  const cands: { h: Hit; also: string[] }[] = [];
  for (const h of a.hits) {
    const r = h.rows[0];
    const same = cands.find((c) => itemName(c.h.rows[0]) === itemName(r) && groupName(c.h.rows[0]) === groupName(r) && hitText(c.h) === hitText(h));
    if (same) {
      if (same.h.rows[0].doc !== r.doc) same.also.push(`${r.doc} p.${r.page}`);
    } else if (cands.length < 3) cands.push({ h, also: [] });
  }
  const m = plainName(a.machine?.name ?? '');
  const missing = a.missing.filter((x) => !/^[A-Z0-9/]+$/.test(x)).map((x) => `“${x}”`);
  const unasked = a.unasked.map((x) => `“${x}”`);
  return (
    <div className="callout callout-caution spec-unsure" role="status">
      <p className="callout-title">{t('Not sure which spec you mean.', '確信がありません。どの仕様のことですか？')}</p>
      <p>
        {missing.length > 0 &&
          t(`No row of the ${m} spec table says ${missing.join(' and ')}, so none is shown as the answer. `, `${m} の仕様表に${missing.join('・')}を含む行がないため、回答としては表示しません。`)}
        {!missing.length && unasked.length > 0 &&
          t(
            `The row that matches also says ${unasked.join(' and ')}, which the question does not ask for: it is another spec, so it is not shown as the answer. `,
            `該当する行には質問にない${unasked.join('・')}が含まれ、別の仕様のため、回答としては表示しません。`,
          )}
        {t(`Pick one of these rows from the ${m} spec table, or add a word to the question:`, `${m} の仕様表から選ぶか、質問に言葉を足してください。`)}
      </p>
      <ul className="spec-choices">
        {cands.map(({ h, also }) => (
          <li key={h.key}>
            <button type="button" onClick={() => choose(h)}>
              <span className="spec-choice-item">
                {itemName(h.rows[0])}
                {gloss(h.rows[0]) && <span className="spec-gloss">{gloss(h.rows[0])}</span>}
                <span className="spec-choice-grp">
                  {editionLabel(h.rows[0].edition) && `${editionLabel(h.rows[0].edition)} › `}
                  {groupName(h.rows[0])}
                </span>
              </span>
              <span className="spec-choice-val">
                {linesOf(h.rows).map((l, i) => (
                  <span key={i} className="spec-choice-line">
                    {l.label && <span className="spec-multi-lbl">{l.label}</span>}
                    <Cells cells={l.cells} />
                    {l.cond && <span className="spec-cond">{l.cond}</span>}
                  </span>
                ))}
              </span>
              <span className="spec-choice-pg">
                <span>{srcShort(h.rows[0].doc, h.rows[0].page)}</span>
                {also.map((x) => (
                  <span key={x} className="spec-choice-also">
                    {t(`also ${x}`, `${x} にも同じ値`)}
                  </span>
                ))}
              </span>
            </button>
          </li>
        ))}
      </ul>
      <ScopeNote />
    </div>
  );
}

function CrossList({ a, link }: { a: Answer; link: (c: CrossEntry) => string }) {
  const c = a.concept!;
  const min = a.crossMin;
  const read = a.cross.filter((x) => x.max !== null);
  const unread = a.cross.filter((x) => x.max === null);
  const yes = min === null ? read : read.filter((x) => x.max! >= min);
  const no = min === null ? [] : read.filter((x) => x.max! < min);
  const row = (x: CrossEntry) => {
    const r = x.hit.rows[0];
    return (
      <tr key={x.hit.key}>
        <th scope="row">
          <Link to={link(x)}>{plainName(x.model)}</Link>
          {editionLabel(x.edition) && <span className="spec-cross-ed">{editionLabel(x.edition)}</span>}
        </th>
        <td>
          {linesOf(x.hit.rows).map((l, i) => (
            <span key={i} className="spec-multi-line">
              {l.label && <span className="spec-multi-lbl">{l.label}</span>}
              <Cells cells={l.cells} />
            </span>
          ))}
        </td>
        <td className="spec-cross-pg">{srcShort(r.doc, r.page)}</td>
      </tr>
    );
  };
  const table = (xs: CrossEntry[]) => (
    <table className="spec-cross">
      <tbody>{xs.map(row)}</tbody>
    </table>
  );
  return (
    <section className="card spec-crossbox">
      <h2 className="spec-item">
        {min === null
          ? t(`${c.en[0].toUpperCase() + c.en.slice(1)} by machine`, `機種別の${c.ja}`)
          : t(`Machines with a ${c.en} of ${min} mm or more`, `${c.ja}が ${min} mm 以上の機種`)}
      </h2>
      <p className="spec-note">
        {t(
          'From the manual spec tables. Each machine is placed by the largest figure in its row, options included: open the machine to check which option gives it before quoting.',
          '取説の仕様表より。各機種は行の中で最大の数値（オプションを含む）で並べています。引用前に機種を開いて、どのオプションの値かをご確認ください。',
        )}
      </p>
      {yes.length ? table(yes) : <p className="note">{t('No machine in the table reaches that figure.', '表の中にその数値に達する機種はありません。')}</p>}
      {no.length > 0 && (
        <details className="spec-cross-more">
          <summary>{t(`Below ${min} mm (${no.length})`, `${min} mm 未満（${no.length}）`)}</summary>
          {table(no)}
        </details>
      )}
      {unread.length > 0 && (
        <details className="spec-cross-more" open>
          <summary>{t(`Figure not read automatically: check the value (${unread.length})`, `数値を自動で読めなかった機種：値をご確認ください（${unread.length}）`)}</summary>
          {table(unread)}
        </details>
      )}
    </section>
  );
}

// ---------------------------------------------------------------------------
interface TableLine {
  run: number;
  item: string;
  label: string;
  cells: SpecRow[];
  page: string;
  conflict: string;
  text: string;
}
interface Block {
  group: string;
  lines: TableLine[];
}

/** The machine's rows as sections (one per group), each item named once, header-less columns kept as lines. */
function toBlocks(rows: SpecRow[]): Block[] {
  const out: Block[] = [];
  let run = 0;
  for (let i = 0; i < rows.length; ) {
    const r = rows[i];
    let j = i + 1;
    while (j < rows.length && rows[j].group === r.group && rows[j].item === r.item) j++;
    const part = rows.slice(i, j);
    const ls = linesOf(part);
    let b = out[out.length - 1];
    if (!b || b.group !== r.group) {
      b = { group: r.group, lines: [] };
      out.push(b);
    }
    const item = itemName(r);
    const group = groupName(r);
    for (const l of ls) {
      const cells = l.cells;
      const label = [l.label, l.cond].filter(Boolean).join(' · ');
      b.lines.push({
        run,
        item,
        label,
        cells,
        page: pageCell(cells[0] ?? part[0]),
        conflict: cells.map(conflictText).find(Boolean) ?? '',
        text: [group, item, label, ...cells.map((c) => textOf(segsOf(c)))].join(' ').normalize('NFKC').toLowerCase(),
      });
    }
    run++;
    i = j;
  }
  return out;
}

/** A document as the table header names it: "English manual 4800679EBI", "Options Guide Ver.4.0", "nakamura-tome.com". */
const srcName = (d: string) => (docKind(d) === 'guide' ? t('Options Guide Ver.4.0', 'オプション説明書 Ver.4.0') : docKind(d) === 'web' ? d : `${docLabel(d)} ${d}`);

export function MachineTable({ e, model, lang }: { e: Engine; model: string; lang: Lang }) {
  const all = e.data.rows.filter((r) => r.model === model);
  // the manual's (or catalog's) rows by edition; the machine configuration rows of every spec follow them
  const base = all.filter((r) => !isCfgRow(r));
  const cfg = all.filter(isCfgRow);
  const langs = [...new Set((base.length ? base : all).map((r) => r.lang))];
  const [show, setShow] = useState<Lang>(langs.includes(lang) ? lang : langs[0]);
  const editions = base.length ? [...new Set(base.map((r) => r.edition))] : [''];
  const [ed, setEd] = useState(editions[0]);
  const [filter, setFilter] = useState('');
  const cfgSpecs = new Set(cfg.map((r) => r.edition).filter(Boolean)).size > 1;
  const hasManual = all.some((r) => !isGenerated(r));
  const rows = [
    ...base.filter((r) => r.lang === show && r.edition === ed),
    ...cfg.filter((r) => r.lang === show).map((r) => (cfgSpecs && r.edition ? { ...r, group: `${r.group} · ${editionLabel(r.edition)}` } : r)),
  ];
  const docs = [...new Set(rows.map((r) => r.doc))];
  const blocks = toBlocks(rows);
  const f = filter.trim().normalize('NFKC').toLowerCase();
  const shown = blocks
    .map((b) => ({ ...b, lines: f ? b.lines.filter((l) => l.text.includes(f) || b.group.normalize('NFKC').toLowerCase().includes(f)) : b.lines }))
    .filter((b) => b.lines.length);
  const hasOpt = shown.some((b) => b.lines.some((l) => l.label));
  const cols = hasOpt ? 4 : 3;

  // The header sticks under the site's own sticky navigation.
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    const nav = document.querySelector<HTMLElement>('.nav-stack');
    const set = () => {
      const h = nav && getComputedStyle(nav).position === 'sticky' ? nav.offsetHeight : 0;
      ref.current?.style.setProperty('--spec-stick', `${h}px`);
    };
    set();
    window.addEventListener('resize', set);
    return () => window.removeEventListener('resize', set);
  }, []);

  const source = docs.map(srcName).join(t(', ', '、'));
  return (
    <section className="spec-all" ref={ref}>
      <div className="spec-all-head">
        <h2>{t(`All specs: ${model}`, `${model} の全仕様`)}</h2>
        <p className="spec-all-meta">
          {t(`${rows.length} values from ${source}`, `${source} より ${rows.length} 項目`)}
          {langs.length === 1 && base[0] && <> · {langNote(base[0], false)}</>}
        </p>
      </div>
      <div className="spec-all-tools">
        {editions.length > 1 && (
          <div className="seg" role="group" aria-label={t('Edition', '仕様')}>
            {editions.map((x) => (
              <button key={x || 'std'} type="button" aria-pressed={x === ed} onClick={() => setEd(x)}>
                {editionLabel(x) || t('Standard', '標準')}
              </button>
            ))}
          </div>
        )}
        {langs.length > 1 && (
          <div className="seg" role="group" aria-label={t('Manual language', '取説の言語')}>
            {(['ja', 'en'] as const).map((l) => (
              <button key={l} type="button" aria-pressed={l === show} onClick={() => setShow(l)}>
                {hasManual ? (l === 'ja' ? t('Japanese manual', '日本語版取説') : t('English manual', '英語版取説')) : l === 'ja' ? t('Japanese', '日本語') : t('English', '英語')}
              </button>
            ))}
          </div>
        )}
        <input
          className="search spec-filter"
          type="search"
          value={filter}
          onChange={(ev) => setFilter(ev.target.value)}
          placeholder={t('Filter this table', 'この表を絞り込む')}
          aria-label={t('Filter this table', 'この表を絞り込む')}
        />
      </div>
      {shown.length === 0 ? (
        <p className="note">{t(`No row in this table contains “${filter.trim()}”.`, `「${filter.trim()}」を含む行はこの表にありません。`)}</p>
      ) : (
        <table className={`spec-table${hasOpt ? ' has-opt' : ''}`}>
          <thead>
            <tr>
              <th scope="col">{t('Item', '項目')}</th>
              {hasOpt && <th scope="col">{t('Option', 'オプション等')}</th>}
              <th scope="col">{t('Value', '値')}</th>
              <th scope="col" className="spec-pg">
                {t('Page', 'ページ')}
              </th>
            </tr>
          </thead>
          {shown.map((b, bi) => (
            <tbody key={bi}>
              <tr className="spec-sec">
                <th colSpan={cols} scope="colgroup">
                  {labelCase(tidy(b.group)) || '—'}
                </th>
              </tr>
              {b.lines.map((l, i) => {
                const first = i === 0 || b.lines[i - 1].run !== l.run;
                return (
                  <tr key={i} className={`${first ? 'is-first' : 'is-cont'}${l.conflict ? ' is-conflict' : ''}`}>
                    <td className="spec-td-item">{first ? l.item : <span className="visually-hidden">{l.item}</span>}</td>
                    {hasOpt && <td className="spec-td-opt">{l.label}</td>}
                    <td className="spec-td-val">
                      <Cells cells={l.cells} />
                      {l.conflict && (
                        <span className="spec-flag" title={l.conflict}>
                          ⚠ {t('EN/JP differ', '日英で相違')}
                        </span>
                      )}
                    </td>
                    <td className="spec-pg">{l.page}</td>
                  </tr>
                );
              })}
            </tbody>
          ))}
        </table>
      )}
    </section>
  );
}

const EXAMPLES = () =>
  t(
    ['What bar size can the WY-150V do?', 'SC-100 machine weight', 'How many turrets does the WY-150V have?', 'which machines take 80 mm bar?', 'SC-100 breaker size'],
    ['WY-150Vの棒材作業能力は？', 'SC-100の機械質量', 'WY-150Vのタレットは何個？', '80mmのバーが通る機種は？', 'SC-100のブレーカ容量'],
  );

function MachinePicker({ e, q, run }: { e: Engine; q: string; run: (s: string) => void }) {
  // the machines the question already names come out, so the chosen one is the only one ("WT-150II vs WT-150V")
  const key = (s: string) => s.normalize('NFKC').toUpperCase().replace(/Ⅱ/g, 'II').replace(/[^A-Z0-9]/g, '');
  const spec = e.index.models
    .reduce((s, m) => (key(s).includes(key(m)) || key(s).includes(key(m).replace(/II/g, '2')) ? stripModel(s, m) : s), q)
    .replace(/\s+/g, ' ')
    .trim();
  return (
    <div className="spec-chips">
      {e.index.models.map((m) => (
        <button key={m} type="button" className="chip" onClick={() => run(`${m} ${spec}`)}>
          {m}
        </button>
      ))}
    </div>
  );
}

export default function SpecSearch() {
  const [params, setParams] = useSearchParams();
  const q = params.get('q') ?? '';
  const pick = params.get('pick') ?? '';
  const browse = params.get('m') ?? '';
  const [text, setText] = useState(q);
  const [gate, setGate] = useState<Gate>({ kind: 'loading' });
  const e = gate.kind === 'ready' ? gate.e : null;
  const uiLang = t<Lang>('en', 'ja');
  // Answers come from the manual in the question's language; the page language only sets the labels.
  const qLang = questionLang(q);

  useEffect(() => {
    loadEngine().then(setGate, () => setGate({ kind: 'error' }));
  }, []);
  // Keep the box in step with the address (examples, back/forward).
  const [shownQ, setShownQ] = useState(q);
  if (q !== shownQ) {
    setShownQ(q);
    setText(q);
  }

  const answer = useMemo(() => (e && q.trim() ? e.ask(q, { k: 6, pick: pick || undefined }) : null), [e, q, pick]);

  const run = (s: string) => {
    const next = new URLSearchParams();
    if (s.trim()) next.set('q', s.trim());
    setParams(next);
    if (s.trim()) mark('sales:specs');
  };
  const choose = (h: Hit) => setParams(new URLSearchParams({ q, pick: h.key }));
  const crossLink = (c: CrossEntry) => {
    const phrase = qLang === 'ja' ? answer?.concept?.ja : answer?.concept?.en;
    return `/?${new URLSearchParams({ q: `${c.model} ${phrase ?? ''}`.trim(), pick: c.hit.key })}`;
  };
  const browseModel = answer?.machine?.inTable ? answer.machine.name : browse;
  const tableLang = q.trim() ? qLang : uiLang;

  const top = answer?.state === 'answer' ? answer.main[0].rows[0] : undefined;
  const note = e && top && top.lang !== qLang ? langNote(top, e.index.langs(top.model).has(qLang)) : '';
  const enOnlyHint =
    e && answer?.machine?.inTable && qLang === 'ja' && !e.index.langs(answer.machine.name).has('ja')
      ? t('', 'この機種は英語版のみ収録のため、英語の項目名（例：Bar capacity）でもお試しください。')
      : '';
  const m = answer?.machine?.name ?? '';
  const cLabel = answer?.concept ? t(answer.concept.en, answer.concept.ja) : '';
  // the manuals the table cites (not the catalog, the Options Guide or web pages)
  const manualCount = useMemo(() => (e ? new Set(e.data.rows.filter((r) => docKind(r.doc) === 'en' || docKind(r.doc) === 'ja').map((r) => r.doc)).size : 0), [e]);

  return (
    <>
      {!q && (
        <p className="lead spec-lead">
          {t(
            'Type a machine name and the spec you need. The answer is the row from the manual, with its page, not an AI summary.',
            '機種名と知りたい仕様を入力してください。取扱説明書の該当する行を、ページ番号付きでそのまま表示します（AIの回答ではありません）。',
          )}
        </p>
      )}
      <form
        className={`spec-form${q ? ' has-q' : ''}`}
        role="search"
        onSubmit={(ev) => {
          ev.preventDefault();
          run(text);
        }}
      >
        <input
          className="search spec-input"
          type="search"
          value={text}
          onChange={(ev) => setText(ev.target.value)}
          placeholder={t('e.g. What bar size can the WY-150V do?', '例：WY-150Vの棒材作業能力は？')}
          aria-label={t('Spec question', '仕様の質問')}
          autoFocus={!q}
        />
        <button className="btn btn-primary" type="submit">
          {t('Search', '検索')}
        </button>
      </form>
      <p className="small muted spec-covers">
        {t(
          'Covers the manuals’ spec tables, NC specifications and installation conditions, plus machine layouts and options from the catalog and the Options Guide.',
          '対象：取扱説明書の仕様表・NC装置仕様・設置条件と、カタログ・オプション説明書の機械構成とオプション。',
        )}
      </p>
      {!q && (
        <div className="spec-examples">
          <span className="spec-examples-label">{t('Try', '例')}</span>
          {EXAMPLES().map((x) => (
            <button key={x} type="button" className="chip" onClick={() => run(x)}>
              {x}
            </button>
          ))}
        </div>
      )}

      <GateNote gate={gate} onLogin={() => loadEngine().then(setGate, () => setGate({ kind: 'error' }))} />
      {gate.kind === 'loading' && q && <p className="muted spec-loading">{t('Loading the spec table…', '仕様表を読み込んでいます…')}</p>}

      {e && answer?.state === 'no-machine' && (
        <div className="callout spec-pick">
          <p className="callout-title">{t('Which machine?', 'どの機種ですか？')}</p>
          <p>{t('Add its name to the question, or pick one:', '質問に機種名を入れるか、下から選んでください。')}</p>
          <MachinePicker e={e} q={q} run={run} />
        </div>
      )}

      {e && answer?.state === 'cross-unsupported' && (
        <div className="callout spec-pick">
          <p>
            {t(
              'Questions across machines cover only bar capacity, max. turning diameter and max. turning length for now. Pick a machine to see its row:',
              '複数機種をまとめて調べられるのは、今のところ棒材作業能力・最大加工径・最大加工長さだけです。機種を選ぶとその行を表示します。',
            )}
          </p>
          <MachinePicker e={e} q={q} run={run} />
        </div>
      )}

      {e && answer?.state === 'cross' && <CrossList a={answer} link={crossLink} />}

      {e && answer?.state === 'no-table' && <NoTable name={answer.machine!.name} installation={e.index.hasGroup(answer.machine!.name, INSTALL_GROUPS)} />}

      {e && answer?.state === 'no-edition' && (
        <div className="callout callout-caution spec-norow" role="status">
          <p className="callout-title">
            <strong>{t(`No ${answer.edition} data here.`, `${answer.edition} のデータはまだ収録されていません。`)}</strong>
          </p>
          <p className="small">
            {t(
              `The table covers the ${m} only; the ${answer.edition} spec differs, so its values are not shown. Check the internal spec sheets or ask the engineering/technical team.`,
              `収録しているのは ${m} のみです。${answer.edition} は仕様が異なるため、値は表示しません。社内仕様書をご確認いただくか、技術部門にお問い合わせください。`,
            )}
          </p>
        </div>
      )}

      {e && answer?.state === 'no-row' && (
        <div className="callout callout-caution spec-norow" role="status">
          <p className="callout-title">
            <strong>
              {isNcConcept(answer.concept?.id)
                ? e.index.hasGroup(m, NC_GROUPS)
                  ? t(`The ${m} NC specifications here do not give the ${cLabel}.`, `${m} のNC装置仕様に${cLabel}の記載はありません。`)
                  : t(`No NC specifications for the ${m} here yet.`, `${m} のNC装置仕様はまだ収録されていません。`)
                : CHAPTER_CONCEPT_IDS.has(answer.concept?.id ?? '')
                  ? t(`No ${cLabel} row for the ${m}: its manuals here do not list it.`, `${m} の取説には${cLabel}の記載がありません。`)
                  : t(`No ${cLabel} row in the ${m} spec table.`, `${m} の仕様表に${cLabel}の行はありません。`)}
            </strong>
          </p>
          <p className="small">
            {isNcConcept(answer.concept?.id)
              ? t('Ask the NC team or check the NC manual. All the machine’s rows are below.', 'NC担当にお問い合わせいただくか、NC取扱説明書をご確認ください。下に機械の全項目を表示しています。')
              : CHAPTER_CONCEPT_IDS.has(answer.concept?.id ?? '')
                ? t('Installation conditions are read from the installation chapter of the manuals; not every manual here has one. All the machine’s rows are below.', '設置条件は取説の据え付けの章から読み取っています。収録している取説すべてにこの章があるわけではありません。下に機械の全項目を表示しています。')
                : t('The manual’s spec table does not list it. All its specs are below.', '取説の仕様表には記載がありません。下に全仕様を表示しています。')}
          </p>
          <ScopeNote />
        </div>
      )}

      {e && answer?.state === 'nothing' && (
        <div className="callout spec-nothing" role="status">
          <p className="callout-title">{t(`Nothing in the ${m} spec table matches.`, `${m} の仕様表に該当する行がありません。`)}</p>
          <p>
            {t('Try other words, or look through all its specs below.', '別の言葉で試すか、下の全仕様をご覧ください。')}
            {enOnlyHint && ` ${enOnlyHint}`}
          </p>
          <ScopeNote />
        </div>
      )}

      {e && answer?.state === 'not-sure' && <NotSure a={answer} choose={choose} />}

      {e && answer?.state === 'answer' && (
        <>
          <AnswerCard a={answer} siteId={e.siteIdOf(answer.main[0].model)} note={note} />
          {answer.others.length > 0 && (
            <section className="spec-also">
              <h3>{t('Other rows that match', 'その他の候補')}</h3>
              <ul>
                {answer.others.map((h) => (
                  <AlsoRow key={h.key} hit={h} />
                ))}
              </ul>
            </section>
          )}
        </>
      )}

      {e && browseModel && <MachineTable key={`${browseModel}|${tableLang}`} e={e} model={browseModel} lang={tableLang} />}

      {e && !q && (
        <section className="spec-cover">
          <h2 className="spec-cover-title">
            {t(`Machines in the spec table (${e.index.models.length})`, `仕様表に入っている機種（${e.index.models.length}）`)}
            <span className="spec-cover-hint">{t('Pick one to see all its specs', '選ぶと全仕様を表示します')}</span>
          </h2>
          <div className="spec-chips spec-machine-grid">
            {e.index.models.map((x) => (
              <button key={x} type="button" className="chip" aria-pressed={x === browse} onClick={() => setParams(new URLSearchParams({ m: x }))}>
                {x}
              </button>
            ))}
          </div>
        </section>
      )}

      <p className="small muted spec-foot">
        {t(
          `Source: ${manualCount} customer manuals (English and Japanese; operation and maintenance manuals): their machine specification tables, NC specifications, installation conditions (power, air supply, site) and spindle–motor combination lists, extracted ${e?.data.built ?? ''} and checked value by value against the pages; and the SC-200IIL catalog. Where the English and Japanese manuals disagree, both values are shown. Machine configuration (turrets, their sides and axes, spindles, channels, tailstock, parts catchers) comes from the General Catalog E0701, the Options Guide Ver.4.0 and the product pages, each cited with its page. Machines without a manual spec table here (AS-200, SC-200II, SC-300IIL, NTY3-100V and newer ones) have only these, their catalog figures and, for some, the installation conditions of their manual. Not covered: the full NC function lists and full option lists.`,
          `出典：お客様向け取扱説明書${manualCount}冊（日本語版・英語版。取扱説明書・保守説明書）の機械仕様表、NC装置仕様、設置条件（電源・エア・設置場所）、主軸・モータ組み合わせ表。${e?.data.built ?? ''} に抽出し、ページと1件ずつ照合しています。ほかに SC-200IIL カタログ。日本語版と英語版で値が異なる箇所は両方を表示します。機械構成（タレットの数・左右・軸、主軸、系統、テールストック、パーツキャッチャ）は総合カタログ E0701、オプション説明書 Ver.4.0、製品ページより、それぞれページ付きで記載しています。取説の仕様表が未収録の機種（AS-200、SC-200II、SC-300IIL、NTY3-100V、新機種など）は、これらとカタログ値、一部の機種は取説の設置条件のみです。未収録：NC機能の全一覧、オプションの全一覧。`,
        )}
      </p>
      {e && (
        <p className="small muted">
          {t('Found a wrong or missing value? Editors can correct it on ', '値の誤りや不足を見つけたら、編集担当が ')}
          <Link to="/update">{t('Update data', 'データ更新')}</Link>
          {t('.', ' ページで修正できます。')}
        </p>
      )}
    </>
  );
}

function NoTable({ name, installation }: { name: string; installation: boolean }) {
  const m = MODELS.find((x) => plainName(x.name) === plainName(name));
  const s = m ? SPECS[m.id] : undefined;
  const n = plainName(name);
  return (
    <div className="callout spec-notable">
      <p className="callout-title">
        <strong>{t(`There is no manual spec table for the ${n} here yet.`, `${n} の取扱説明書の仕様表はまだ収録されていません。`)}</strong>
      </p>
      {s && s.maxDia !== null && (
        <p className="small">
          {t('Catalog figures (General Catalog E0701, not from a manual): ', 'カタログ値（総合カタログE0701、取説ではありません）：')}
          {t(
            `max. turning Ø${s.maxDia} × ${s.maxLen} mm · bar Ø${s.bar}${s.barOp ? ` (op. Ø${s.barOp})` : ''}${s.chuck ? ` · chuck ${s.chuck}` : ''}`,
            `最大加工径 φ${s.maxDia} mm・最大加工長さ ${s.maxLen} mm・棒材 φ${s.bar}${s.barOp ? `（OP φ${s.barOp}）` : ''}${s.chuck ? `・チャック ${String(s.chuck).replace(/[″"”]/g, 'インチ')}` : ''}`,
          )}
        </p>
      )}
      <p className="small">
        {t(
          `Its machine configuration is here: ask, for example, “${n} how many turrets”, “${n} tailstock?” or “${n} parts catcher”. Its configuration rows are below.`,
          `機械構成は調べられます。例：「${n}のタレットは何個」「${n}にテールストックはある？」「${n}のパーツキャッチャ」。下に機械構成の行を表示しています。`,
        )}
      </p>
      {installation && (
        <p className="small">
          {t(
            `The installation conditions of its manual (power, breaker, air supply, site) are here too: ask, for example, “${n} breaker” or “${n} air pressure”.`,
            `取説の設置条件（電源・ブレーカ・エア・設置場所）も調べられます。例：「${n}のブレーカ」「${n}のエア圧」。`,
          )}
        </p>
      )}
      {m && (
        <p className="small">
          <a className="text-link" href={learningCenterPage(m.id)} target="_blank" rel="noreferrer">
            {t(`Open the ${n} page in the Learning Center`, `ラーニングセンターで ${n} のページを開く`)}
          </a>
        </p>
      )}
      <ScopeNote />
    </div>
  );
}

/** Where the search stops. Salespeople also ask what no customer manual gives (prices, lead times, …). */
function ScopeNote() {
  return (
    <p className="small spec-scope">
      {t(
        'This search covers the spec tables, NC specifications and installation conditions in the customer manuals, and the machine layouts and options in the General Catalog and the Options Guide. If it isn’t here, check the internal spec sheets or ask the engineering/technical team.',
        'この検索の対象は、お客様向け取扱説明書の仕様表・NC装置仕様・設置条件と、総合カタログ・オプション説明書の機械構成とオプションです。ここにない場合は、社内仕様書をご確認いただくか、技術部門にお問い合わせください。',
      )}
    </p>
  );
}

/** The table could not be shown: why, or the password form. */
function GateNote({ gate, onLogin }: { gate: Gate; onLogin: () => void }) {
  if (gate.kind === 'error') return <p className="note">{t('The spec table could not be loaded. Reload the page to try again.', '仕様表を読み込めませんでした。ページを再読み込みしてください。')}</p>;
  if (gate.kind === 'empty')
    return (
      <p className="note">
        {t('The spec table has not been loaded on this site yet. Editors can upload it on ', 'このサイトにはまだ仕様表が登録されていません。編集担当が ')}
        <Link to="/update">{t('Update data', 'データ更新')}</Link>
        {t('.', ' ページで登録できます。')}
      </p>
    );
  if (gate.kind === 'no-api')
    return (
      <p className="note">
        {t('Spec search only works on its own site for Nakamura-Tome staff, not from a plain file or a static preview.', '仕様検索は中村留社内向けの専用サイト上でのみ利用できます（ファイルを直接開いた場合や静的なプレビューでは使えません）。')}
      </p>
    );
  if (gate.kind === 'login') return <SpecLogin onDone={onLogin} />;
  return null;
}

/** The loaded spec table, for pages other than the search (Machines): the same loading notes and password form. */
export function WithEngine({ children }: { children: (e: Engine) => ReactNode }) {
  const [gate, setGate] = useState<Gate>({ kind: 'loading' });
  useEffect(() => {
    loadEngine().then(setGate, () => setGate({ kind: 'error' }));
  }, []);
  if (gate.kind === 'ready') return <>{children(gate.e)}</>;
  if (gate.kind === 'loading') return <p className="muted spec-loading">{t('Loading the spec table…', '仕様表を読み込んでいます…')}</p>;
  return <GateNote gate={gate} onLogin={() => loadEngine().then(setGate, () => setGate({ kind: 'error' }))} />;
}
