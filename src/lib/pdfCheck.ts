/**
 * Checking uploaded rows against the manual PDF, in the browser.
 *
 * For each new or changed row of an uploaded Excel whose Document matches an attached PDF:
 *   1. find the cited page: the PDF's own page labels if it has them, else the page number printed
 *      in the page's header or footer ("16-2", "APP－3", "付録－2"), else every page;
 *   2. check that every metric figure of the Value is on that page (inch and gallon conversions in
 *      brackets are ignored), and that the item name, or most of its words, is there too.
 * The check proves the figures are printed on that page, not that they sit in the right cell.
 * Measured on the 9,628 verified rows and their source PDFs: every row passes; a changed last digit
 * is caught about 87% of the time (the wrong figure is sometimes printed elsewhere on the page).
 *
 * Pure functions here; the PDF is read by extractPdf() with pdf.js, passed in by the caller
 * (pdfLoad.ts in the browser, the legacy build in Node scripts), so this file stays light.
 */
import { docKind, norm } from './specSearch.ts';

/** Key text: case, width, spaces and PDF hyphenation do not matter ("diame- ter" = "diameter"). */
export const keyText = (s: string) => norm(s ?? '').replace(/\s+/g, '');

/** Documents the check never reads: the General Catalog E0701, the Options Guide and web pages (machine configuration rows). */
export const noPdfDoc = (doc: string) => doc === 'E0701' || docKind(doc) === 'guide' || docKind(doc) === 'web';

export interface PdfPage {
  n: number; // 1-based page index in the file
  label: string; // the PDF's page label, '' when it has none
  items: string[]; // text items in reading order; '\n' marks a line end
}

export interface PdfDoc {
  file: string;
  doc: string; // manual number, from the file name or chosen by the editor ('' = unknown)
  pages: PdfPage[];
}

export type Mark = 'ok' | 'warn' | 'none';

export interface PdfCheck {
  mark: Mark; // ok = found on the page, warn = not found, none = no PDF for this document
  solid: boolean; // ok, on the one page the label points to, with the item name in full
  doc?: string;
  page?: string; // the cited page
  pdfPage?: number; // where it was looked for / found (1-based)
  how?: 'label' | 'printed' | 'search';
  missing: string[]; // figures not found
  itemFound: boolean;
  why: { en: string; ja: string }; // one line for the preview
}

/** The part of a check that decides a row's status (see wholeTable.ts). */
export type RowCheckResult = Pick<PdfCheck, 'mark' | 'solid' | 'doc' | 'page'>;

// ---------------------------------------------------------------------------
// Text helpers

const DASH = /[‐-―−－]/g;
const TILDE = /[～~∼〜〜]/g;
/** Label text: width, dashes, spaces and case do not matter ("APP－3" = "app-3"). */
export const labelKey = (s: string) => s.normalize('NFKC').replace(DASH, '-').replace(/\s+/g, '').toLowerCase();
/** Page or value text for "is it in there": no spaces, one kind of dash and tilde, PDF hyphenation joined. */
export const flat = (s: string) =>
  s
    .normalize('NFKC')
    .replace(DASH, '-')
    .replace(TILDE, '~')
    .toLowerCase()
    .replace(/([a-z])-\s+([a-z])/g, '$1$2')
    .replace(/\s+/g, '');

/** "1,200" -> "1200"; numbers as written, no sign. */
function numbersIn(s: string): string[] {
  const t = s.normalize('NFKC').replace(/(\d),(\d{3})(?!\d)/g, '$1$2');
  return t.match(/\d+(?:\.\d+)?/g) ?? [];
}

const sameNumber = (a: string, b: string) => a === b || Number(a) === Number(b);

/**
 * The metric figures of a value: every number outside brackets that hold a conversion
 * ("810 (31.89)" -> 810, "60Hz: 30(7.93)" -> 60, 30). Brackets with words or % stay.
 */
export function metricFigures(value: string): string[] {
  const v = value.normalize('NFKC');
  const stripped = v.replace(/[[(]([^\])]*)[\])]/g, (all, inner: string) => (/\d/.test(inner) && /^[\s\d.,±×x*/~\-+]+$/.test(inner.replace(TILDE, '~')) ? ' ' : all));
  return numbersIn(stripped);
}

/** The words of an item that should be on the page: English words of 3+ letters, Japanese character pairs. */
export function itemWords(item: string): string[] {
  const s = item.normalize('NFKC').toLowerCase().replace(/([a-z])-\s+([a-z])/g, '$1$2');
  const stop = new Set(['the', 'and', 'for', 'of', 'max', 'min', 'with', 'per']);
  const en = (s.match(/[a-z]{3,}/g) ?? []).filter((w) => !stop.has(w));
  const ja: string[] = [];
  for (const run of s.replace(/\s+/g, '').match(/[぀-ヿ㐀-鿿]+/g) ?? []) {
    if (run.length === 1) ja.push(run);
    for (let i = 0; i + 1 < run.length; i++) ja.push(run.slice(i, i + 2));
  }
  return [...new Set([...en, ...ja])];
}

export function pageText(p: PdfPage): string {
  return p.items.join('');
}

// ---------------------------------------------------------------------------
// Finding the page

/** Manual number in a file name: "4800000EAA_p252-259.pdf", "XX100 4800000EAA.pdf", "E0002.pdf". */
export function docFromFileName(name: string, known: string[] = []): string {
  const up = name.toUpperCase();
  const hit = [...known].sort((a, b) => b.length - a.length).find((d) => d && up.includes(d.toUpperCase()));
  if (hit) return hit;
  return /\d{7}[A-Z][A-Z0-9]*/.exec(up)?.[0] ?? /(?:^|[^A-Z0-9])(E\d{4})(?!\d)/.exec(up)?.[1] ?? '';
}

/** Pages whose printed number (in the first or last few text items) is `label`. */
function printedPages(pdf: PdfDoc, label: string): PdfPage[] {
  const want = labelKey(label);
  if (!want) return [];
  return pdf.pages.filter((p) => {
    const items = p.items.map(labelKey).filter((s) => s && s !== '\n');
    const edges = [items.slice(0, 12), items.slice(-12)];
    return edges.some((e) => e.some((_, i) => [1, 2, 3].some((n) => i + n <= e.length && e.slice(i, i + n).join('') === want)));
  });
}

export function findPages(pdf: PdfDoc, label: string): { pages: PdfPage[]; how: 'label' | 'printed' | 'search' } {
  if (pdf.pages.some((p) => p.label)) {
    const byLabel = pdf.pages.filter((p) => labelKey(p.label) === labelKey(label));
    if (byLabel.length) return { pages: byLabel, how: 'label' };
  }
  const printed = printedPages(pdf, label);
  if (printed.length) return { pages: printed, how: 'printed' };
  return { pages: pdf.pages, how: 'search' };
}

// ---------------------------------------------------------------------------
// Checking a row

interface OnPage {
  page: PdfPage;
  missing: string[];
  textFound: boolean;
  wordsShare: number; // share of the value's words on the page (text values)
  itemFull: boolean;
  itemShare: number;
  optionFound: boolean;
  near: boolean;
}

/** Are all the figures within one line of most of the item's words? (Stricter than "on the page".) */
function nearItem(page: PdfPage, figs: string[], words: string[]): boolean {
  const lines: string[][] = [[]];
  for (const it of page.items) {
    if (it === '\n') lines.push([]);
    else lines[lines.length - 1].push(it);
  }
  return lines.some((_, i) => {
    const w = lines.slice(Math.max(0, i - 1), i + 2).flat();
    const nums = [...numbersIn(w.join('')), ...numbersIn(w.join(' '))];
    if (!figs.every((f) => nums.some((n) => sameNumber(n, f)))) return false;
    const ft = flat(w.join(''));
    return !words.length || words.filter((x) => ft.includes(flat(x))).length / words.length >= 0.5;
  });
}

function lookOn(page: PdfPage, r: { i: string; o?: string; v: string }, figs: string[]): OnPage {
  const text = pageText(page);
  const nums = new Set([...numbersIn(text), ...numbersIn(page.items.join(' '))]);
  const missing = figs.filter((f) => ![...nums].some((n) => sameNumber(n, f)));
  const ft = flat(text);
  const valueText = flat(r.v.replace(/[[(][^\])]*[\])]/g, ''));
  const valueWords = itemWords(r.v);
  const words = itemWords(r.i);
  const share = words.length ? words.filter((w) => ft.includes(flat(w))).length / words.length : 0;
  const opt = flat(r.o ?? '');
  return {
    page,
    missing,
    textFound: (!!valueText && ft.includes(valueText)) || (!!flat(r.v) && ft.includes(flat(r.v))),
    wordsShare: valueWords.length ? valueWords.filter((w) => ft.includes(flat(w))).length / valueWords.length : 0,
    itemFull: !!flat(r.i) && ft.includes(flat(r.i)),
    itemShare: share,
    optionFound: !opt || ft.includes(opt),
    near: !figs.length || nearItem(page, figs, words),
  };
}

const W = (en: string, ja: string) => ({ en, ja });

export function checkRow(r: { i: string; o?: string; v: string; d: string; p: string }, pdf: PdfDoc | undefined): PdfCheck {
  if (noPdfDoc(r.d))
    return { mark: 'none', solid: false, missing: [], itemFound: false, why: W(`No PDF check for ${r.d} (the General Catalog, the Options Guide or a web page).`, `${r.d}（総合カタログ・オプション説明書・ウェブページ）はPDF照合の対象外です。`) };
  if (!pdf) return { mark: 'none', solid: false, missing: [], itemFound: false, why: W('No PDF attached for this document.', 'この資料のPDFは添付されていません。') };
  const figs = metricFigures(r.v);
  const { pages, how } = findPages(pdf, r.p);
  const looks = pages.map((p) => lookOn(p, r, figs));
  // Text values written from several cells ("Servo motor (Upper) Servo motor (Lower)") pass on their words.
  const valueOk = (x: OnPage) => (figs.length ? x.missing.length === 0 : x.textFound || x.wordsShare >= 0.8);
  const itemOk = (x: OnPage) => x.itemFull || x.itemShare >= 0.6;
  const score = (x: OnPage) => (valueOk(x) ? 4 : 0) + (itemOk(x) ? 2 : 0) + x.itemShare - x.missing.length / 10;
  const best = looks.sort((a, b) => score(b) - score(a))[0];
  const base = { doc: pdf.doc, page: r.p, how, pdfPage: best?.page.n, missing: best?.missing ?? figs, itemFound: best ? itemOk(best) : false };
  const where = how === 'search' ? W(`page ${r.p} not found in the PDF; searched every page`, `PDFに ${r.p} ページが見つからず、全ページを検索`) : W(`p.${r.p} (PDF page ${best?.page.n})`, `${r.p}ページ（PDFの${best?.page.n}ページ目）`);
  if (!best) return { mark: 'warn', solid: false, ...base, why: W('The PDF has no text to check.', 'PDFに照合できる文字がありません。') };

  if (valueOk(best) && itemOk(best)) {
    // Solid enough to count as a second reading: on the one cited page, the item name in full, the
    // option heading there too, and the figures within a line of the item (or the text value verbatim).
    const solid = how !== 'search' && pages.length === 1 && best.itemFull && best.optionFound && (figs.length ? best.near : best.textFound);
    return { mark: 'ok', solid, ...base, why: how === 'search' ? W(`Found on PDF page ${best.page.n}, but ${where.en}.`, `PDFの${best.page.n}ページ目で確認（${where.ja}）。`) : W(`Found on ${where.en}.`, `${where.ja}で確認。`) };
  }
  const parts: { en: string; ja: string }[] = [];
  if (!valueOk(best)) parts.push(figs.length ? W(`${best.missing.join(', ')} not on the page`, `${best.missing.join('、')} がページにありません`) : W('the value is not on the page', '値がページにありません'));
  if (!itemOk(best)) parts.push(W('the item name is not on the page', '項目名がページにありません'));
  return { mark: 'warn', solid: false, ...base, why: W(`Not found: ${parts.map((p) => p.en).join('; ')} (${where.en}).`, `未確認：${parts.map((p) => p.ja).join('。')}（${where.ja}）。`) };
}

/** Which attached PDF a row's Document refers to (same manual number, case and spaces ignored). */
export function pdfFor(doc: string, pdfs: PdfDoc[]): PdfDoc | undefined {
  const k = keyText(doc);
  return k ? pdfs.find((p) => p.doc && keyText(p.doc) === k) : undefined;
}

// ---------------------------------------------------------------------------
// Reading a PDF with pdf.js (module passed in, so this file does not pull pdf.js into the bundle)

interface PdfJsLike {
  getDocument(src: { data: Uint8Array; verbosity?: number; isEvalSupported?: boolean }): {
    promise: Promise<{
      numPages: number;
      getPageLabels(): Promise<string[] | null>;
      getPage(n: number): Promise<{ getTextContent(): Promise<{ items: unknown[] }> }>;
    }>;
    destroy(): Promise<void>;
  };
}

export async function extractPdf(pdfjs: PdfJsLike, data: ArrayBuffer | Uint8Array, file: string, known: string[] = []): Promise<PdfDoc> {
  const task = pdfjs.getDocument({ data: data instanceof Uint8Array && data.constructor === Uint8Array ? data : new Uint8Array(data), verbosity: 0, isEvalSupported: false });
  try {
    const doc = await task.promise;
    const labels = (await doc.getPageLabels().catch(() => null)) ?? [];
    const pages: PdfPage[] = [];
    for (let n = 1; n <= doc.numPages; n++) {
      const tc = await (await doc.getPage(n)).getTextContent();
      const items: string[] = [];
      for (const it of tc.items as { str?: string; hasEOL?: boolean }[]) {
        if (typeof it.str !== 'string') continue;
        items.push(it.str);
        if (it.hasEOL) items.push('\n');
      }
      // A label that is just the page index carries no information.
      const label = labels[n - 1] && labels[n - 1] !== String(n) ? labels[n - 1] : '';
      pages.push({ n, label, items });
    }
    return { file, doc: docFromFileName(file, known), pages };
  } finally {
    await task.destroy();
  }
}
