/**
 * Where the English and Japanese manuals disagree, for the Manual differences page.
 *
 * Built from the live spec table: every row marked "cf" (EN/JP conflict). Rows that share the same
 * conflict note are one difference; their English rows and Japanese rows are shown side by side.
 * Nothing here is stored separately, so the page follows the table as it is updated.
 */
import { cleanRemarks, formatText, labelCase, tidy } from '../pages/specFormat';
import { toRecords, type Rec, type SpecData } from './specSheet';

export interface DiffValue {
  /** Option, column or edition that tells several values apart ("φ65 spec", "Standard"). */
  label: string;
  /** The value as the manual gives it, with its unit. */
  text: string;
  /** A short table note that bears on the value ("Standard (4500)"). */
  remark: string;
}

export interface DiffSide {
  item: string;
  /** Group and edition, for context ("Drive motor · φ80 spec"). */
  where: string;
  values: DiffValue[];
  /** Manual number and pages: "4800542EBU p.APP-2". */
  source: string;
}

export interface ManualDiff {
  key: string;
  machine: string;
  /** One-line summary in each language, or '' when the table has none in readable form. */
  note: { en: string; ja: string };
  en: DiffSide | null;
  ja: DiffSide | null;
}

const clean = (s: string) =>
  labelCase(tidy((s ?? '').trim()))
    .replace(/(?<=[A-Z])- (?=[A-Z])/g, '-')
    // Footnote markers left on a label: "電源 a) b)"
    .replace(/(\s+[a-z0-9]\))+$/, '');
const uniq = (xs: string[]) => [...new Set(xs.filter(Boolean))];

/** A note written as "EN <doc> p.<page>: … | JA …" only repeats the values; it is not shown. */
const readable = (s: string) => (s && !/^(EN|英語版) \S+ p\./.test(s) ? s : '');

/** The note without the machine name at its start, which the table already shows. */
function noteText(s: string, machine: string): string {
  const n = readable((s ?? '').trim());
  return n.startsWith(machine) ? n.slice(machine.length).trim() : n;
}

/** Labels that only number a table column, or name the kind of source, tell the reader nothing. */
const meaningful = (s: string) => (/^col\d+$/i.test(s) || /manual table/i.test(s) ? '' : s);

function side(rows: Rec[], lang: 'en' | 'ja'): DiffSide | null {
  if (!rows.length) return null;
  // Editions are named in English in the table ("φ80 spec"); on the Japanese side say 仕様.
  const ed = (e: string) => (lang === 'ja' ? meaningful(clean(e)).replace(/\s*spec\.?$/i, '仕様') : meaningful(clean(e)));
  const items = uniq(rows.map((r) => clean(r.i)));
  const values = rows.map((r) => {
    const remark = tidy(cleanRemarks(r.r ?? ''));
    // Several items (Z1 and Z2 travel): each value says which. Otherwise its option or edition, if any.
    const label = items.length > 1 ? clean(r.i) : rows.length > 1 ? meaningful(clean(r.o)) || ed(r.e) : meaningful(clean(r.o));
    return {
      label,
      text: formatText(r.v ?? '', r.u ?? ''),
      // Long notes are motor model lists and the like; the manual page has them in full.
      remark: remark.length <= 40 ? remark : '',
    };
  });
  const pages = uniq(rows.map((r) => r.p));
  const docs = uniq(rows.map((r) => r.d));
  const group = uniq(rows.map((r) => clean(r.g)))[0] ?? '';
  const editions = uniq(rows.map((r) => ed(r.e)));
  return {
    item: items.join(' / '),
    where: uniq([group, editions.length === 1 ? editions[0] : '']).join(' · '),
    values,
    source: `${docs.join(', ')} p.${pages.join(', ')}`,
  };
}

export function manualDiffs(data: SpecData): ManualDiff[] {
  const groups = new Map<string, Rec[]>();
  for (const r of toRecords(data)) {
    if (r.s !== 'cf') continue;
    const key = `${r.m}\u0000${r.c || r.cj || r.id}`;
    const g = groups.get(key);
    if (g) g.push(r);
    else groups.set(key, [r]);
  }
  const out: ManualDiff[] = [];
  for (const [key, rows] of groups) {
    const machine = rows[0].m;
    out.push({
      key,
      machine,
      note: { en: noteText(rows[0].c, machine), ja: noteText(rows[0].cj, machine) },
      en: side(rows.filter((r) => r.l !== 'ja'), 'en'),
      ja: side(rows.filter((r) => r.l === 'ja'), 'ja'),
    });
  }
  // Machines in table order; a machine's differences stay together.
  const first = new Map<string, number>();
  out.forEach((d, i) => first.has(d.machine) || first.set(d.machine, i));
  return out.map((d, i) => ({ d, i })).sort((a, b) => first.get(a.d.machine)! - first.get(b.d.machine)! || a.i - b.i).map(({ d }) => d);
}
