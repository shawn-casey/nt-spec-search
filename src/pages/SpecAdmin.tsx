import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import SpecLogin from '../components/SpecLogin';
import { SPEC_SITE } from '../data/specSite';
import { isJa, t } from '../i18n';
import { downloadMaster, localDate, masterFileName } from '../lib/excelFiles';
import { checkRow, docFromFileName, pdfFor, type PdfCheck, type PdfDoc } from '../lib/pdfCheck';
import { fetchSpecs, fetchVersion, onSessionChange, publish, rememberedName, rememberName, rollback, session, specsChanged, versions, type VersionInfo } from '../lib/specData';
import { compile, diff, parseSheet, readStamp, SHEET_COLS, toRecords, type Diff, type Rec, type SheetProblem, type SpecData } from '../lib/specSheet';
import { findRecent, findUndos, rowMap, walkVersions, type Recent, type RowEdit, type Undo } from '../lib/staleBase';
import { compileWhole, type WholeResult } from '../lib/wholeTable';

const EMBED = import.meta.env.VITE_SPECS_EMBED === '1';
const EMPTY: SpecData = { cols: [], rows: [] };

/** The uploaded Excel, parsed. */
type FullFile = { name: string; recs: Rec[]; stamp: number | null };

type Full =
  | { kind: 'idle' }
  | { kind: 'reading'; name: string }
  | { kind: 'problems'; name: string; problems: SheetProblem[] }
  | { kind: 'preview'; name: string; first: boolean; next: SpecData; d: Diff; whole: WholeResult | null; checks: Map<string, PdfCheck> };

/** Would the upload undo newer edits? (See staleBase.ts.) */
type Stale =
  | { kind: 'none' }
  | { kind: 'checking'; at?: number }
  | { kind: 'undo'; from: number; to: number; undos: Undo[] }
  | { kind: 'unknown'; why: 'no-stamp' | 'too-old' | 'newer'; from: number | null; to: number; recent: Recent[] }
  | { kind: 'error'; detail: string };

type Done = { v: VersionInfo; file: string; data: SpecData; note: string; rollback?: number } | null;

const fieldName = (k: string) => SHEET_COLS.find((c) => c.key === k)?.[isJa() ? 'ja' : 'en'] ?? k;
const label = (r: Rec) => [r.l === 'ja' ? 'JA' : 'EN', r.e, r.g, r.i, r.o].filter(Boolean).join(' · ');
const range = (from: number, to: number) => (from + 1 === to ? t(`version ${to}`, `版 ${to}`) : t(`versions ${from + 1}…${to}`, `版 ${from + 1}〜${to}`));

/** Every sheet of a workbook. */
async function readSheets(file: File): Promise<{ sheet: string; data: unknown[][] }[]> {
  const { default: readXlsxFile } = await import('read-excel-file/browser');
  return (await readXlsxFile(file)) as { sheet: string; data: unknown[][] }[];
}

/** Read PDFs (pdf.js, loaded on demand) and add them to the list, replacing files of the same name. */
async function loadPdfs(files: File[], known: string[], existing: PdfDoc[]): Promise<PdfDoc[]> {
  const { readPdfFile } = await import('../lib/pdfLoad');
  const read: PdfDoc[] = [];
  for (const f of files) read.push(await readPdfFile(f, known));
  return [...existing.filter((d) => !read.some((x) => x.file === d.file)), ...read];
}

function Mark({ c }: { c?: PdfCheck }) {
  if (!c) return <span className="spec-mark" />;
  const sym = c.mark === 'ok' ? '✓' : c.mark === 'warn' ? '⚠' : '–';
  return (
    <span className={`spec-mark is-${c.mark}`} title={t(c.why.en, c.why.ja)} aria-label={t(c.why.en, c.why.ja)}>
      {sym}
    </span>
  );
}

/** ✓ / ⚠ / – counts of a PDF check. */
function CheckSummary({ total, checks }: { total: string; checks: PdfCheck[] }) {
  const n = (k: PdfCheck['mark']) => checks.filter((c) => c.mark === k).length;
  return (
    <p className="spec-admin-summary">
      <span className="sum-total">{total}</span>
      <span className="sum-label">{t('PDF check', 'PDF照合')}</span>
      <span className="sum-item">
        <span className="spec-mark is-ok">✓</span> {n('ok')} {t('found on the page', 'ページで確認')}
      </span>
      <span className={`sum-item${n('warn') ? ' is-warn' : ''}`}>
        <span className="spec-mark is-warn">⚠</span> {n('warn')} {t('not found', '未確認')}
      </span>
      <span className="sum-item">
        <span className="spec-mark is-none">–</span> {n('none')} {t('no PDF', 'PDFなし')}
      </span>
    </p>
  );
}

/** The optional "Add the manual PDFs" step. */
function PdfStep({ pdfs, busy, docs, disabled, onFiles, onDoc, notIn }: { pdfs: PdfDoc[]; busy: string; docs: string[]; disabled: boolean; onFiles: (f: File[]) => void; onDoc: (file: string, doc: string) => void; notIn: { en: string; ja: string } }) {
  return (
    <>
      <h3 className="step-title">
        {t('Add the manual PDFs', '取説のPDFを添付')} <span className="step-opt">{t('optional', '任意')}</span>
      </h3>
      <label className="file-field">
        <span className="step-hint">{t('Each new or changed value is looked for on its page in the PDF, so a wrong figure stands out.', '新しい値・変更した値をPDFの該当ページで探すので、誤った数字が見つけやすくなります。')}</span>
        <input
          type="file"
          accept=".pdf,application/pdf"
          multiple
          disabled={disabled || EMBED}
          onChange={(e) => {
            const fs = [...(e.target.files ?? [])];
            e.target.value = '';
            onFiles(fs);
          }}
        />
      </label>
      {busy && <p className="muted small">{t(`Reading ${busy}…`, `${busy} を読み込み中…`)}</p>}
      {pdfs.length > 0 && (
        <ul className="spec-admin-pdfs">
          {pdfs.map((d) => (
            <li key={d.file}>
              <span className="pdf-name">{d.file}</span>
              <span className="pdf-meta">
                {d.pages.length} {t('pages', 'ページ')}
              </span>
              {d.doc && docs.includes(d.doc) ? (
                <span className="pdf-use">{t(`checks rows of ${d.doc}`, `${d.doc} の行を照合`)}</span>
              ) : (
                <label className="pdf-use is-ask">
                  {d.doc ? t(`${d.doc} ${notIn.en} Use it for: `, `${d.doc} ${notIn.ja}照合する資料：`) : t('Which document is this? ', 'どの資料ですか？ ')}
                  <select className="search" value={docs.includes(d.doc) ? d.doc : ''} onChange={(e) => onDoc(d.file, e.target.value)}>
                    <option value="">—</option>
                    {docs.map((x) => (
                      <option key={x}>{x}</option>
                    ))}
                  </select>
                </label>
              )}
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

/** What the site sets a new or changed row to, and why. */
function StatusNote({ r, c, fileS }: { r: Rec; c?: PdfCheck; fileS?: string }) {
  return (
    <div className="muted small">
      {r.s === '2x' && c?.mark === 'ok'
        ? t('Found on the PDF page: saved as read twice (2x).', 'PDFのページで確認：2通りで読み取り（2x）として登録。')
        : r.s === 'ed'
          ? t('Saved as edited by staff (ed).', '社内で編集（ed）として登録。')
          : t(`Saved as ${r.s}.`, `${r.s} として登録。`)}
      {fileS && t(` The file said “${fileS}”; Spec Search sets the check status itself.`, ` ファイルでは「${fileS}」でしたが、確認状態は Spec Search が設定します。`)}
    </div>
  );
}

/** Changed rows, without those whose only change is losing "same in both" because their pair changed (listed apart). */
const shownChanged = (d: Diff, whole: WholeResult | null) => {
  const touched = new Set(whole?.touched ?? []);
  return d.changed.filter((c) => !(touched.has(c.after.id) && c.fields.length === 1 && c.fields[0] === 's'));
};

/** The uploaded Excel compared with the live table. */
function DiffList({ d, whole, checks }: { d: Diff; whole: WholeResult | null; checks: Map<string, PdfCheck> }) {
  const MAX = 150;
  const changed = shownChanged(d, whole);
  const notes = new Set(whole?.notes ?? []);
  const conflicts = new Set(whole?.conflicts ?? []);
  const warnCls = (id: string) => (checks.get(id)?.mark === 'warn' ? 'is-warn' : undefined);
  const why = (id: string) => {
    const c = checks.get(id);
    return c?.mark === 'warn' ? <div className="spec-warn-text small">{t(c.why.en, c.why.ja)}</div> : null;
  };
  return (
    <div className="spec-diff">
      {changed.length > 0 && (
        <section>
          <h3>{t(`Changed (${changed.length})`, `変更（${changed.length}件）`)}</h3>
          <ul className="spec-diff-rows">
            {changed.slice(0, MAX).map(({ before, after, fields }) => (
              <li key={after.id} className={warnCls(after.id)}>
                <Mark c={checks.get(after.id)} /> <span className="muted small">{after.id}</span> {after.m} · {label(after)} <span className="muted small">{after.d} p.{after.p}</span>
                {fields.map((f) => (
                  <div key={f} className="spec-diff-line">
                    <span className="muted small">{fieldName(f)}</span> <del>{before[f] || '—'}</del> → <ins>{after[f] || '—'}</ins>
                  </div>
                ))}
                {whole?.checkRows.some((r) => r.id === after.id) && <StatusNote r={after} c={checks.get(after.id)} fileS={whole.overridden.get(after.id)} />}
                {conflicts.has(after.id) && <div className="muted small">{t('Marked as a conflict between the manuals (cf), with the note above.', '上のメモ付きで、取説間の相違（cf）として登録。')}</div>}
                {notes.has(after.id) && !conflicts.has(after.id) && <div className="muted small">{t('Conflict note changed.', '相違メモが変更されています。')}</div>}
                {why(after.id)}
              </li>
            ))}
          </ul>
        </section>
      )}
      {d.added.length > 0 && (
        <section>
          <h3>{t(`Added (${d.added.length})`, `追加（${d.added.length}件）`)}</h3>
          <ul className="spec-diff-rows">
            {d.added.slice(0, MAX).map((r) => (
              <li key={r.id} className={warnCls(r.id)}>
                <Mark c={checks.get(r.id)} /> {r.m} · {label(r)}: <ins>{r.v}</ins> {r.u} <span className="muted small">{r.d} p.{r.p}</span>
                {whole && <StatusNote r={r} c={checks.get(r.id)} fileS={whole.overridden.get(r.id)} />}
                {why(r.id)}
              </li>
            ))}
          </ul>
        </section>
      )}
      {d.removed.length > 0 && (
        <section>
          <h3>{t(`Removed (${d.removed.length})`, `削除（${d.removed.length}件）`)}</h3>
          <ul>
            {d.removed.slice(0, MAX).map((r) => (
              <li key={r.id}>
                <span className="muted small">{r.id}</span> {r.m} · {label(r)}: <del>{r.v}</del> {r.u}
              </li>
            ))}
          </ul>
        </section>
      )}
      {whole && whole.ignored.length > 0 && (
        <section>
          <h3>{t(`Status change ignored (${whole.ignored.length})`, `確認状態の変更を無視（${whole.ignored.length}件）`)}</h3>
          <p className="small muted">
            {t(
              'In these rows only the Check status differs from the live table. Spec Search sets the check status itself, so the live status is kept. (To mark a conflict, set cf and write a conflict note.)',
              'これらの行は確認状態だけが現在の表と違います。確認状態は Spec Search が設定するため、現在の状態のままにします。（相違として登録するには cf にして相違メモを書きます。）',
            )}
          </p>
          <ul>
            {whole.ignored.slice(0, MAX).map((x) => (
              <li key={x.id}>
                <span className="muted small">{x.id}</span> {x.rec.m} · {label(x.rec)}:{' '}
                {t(`the file says ${x.to || '(empty)'}; kept ${x.from || '(empty)'}`, `ファイルでは ${x.to || '（空欄）'}、現在の ${x.from || '（空欄）'} のまま`)}
              </li>
            ))}
          </ul>
        </section>
      )}
      {whole && whole.touched.length > 0 && (
        <p className="small muted">
          {t(
            `Also updated automatically: ${whole.touched.length} row(s) in the other-language manual no longer count as "same in both manuals" (${whole.touched.slice(0, 8).join(', ')}).`,
            `自動で更新：他言語の取説の ${whole.touched.length} 行は「両方の取説で同じ値」ではなくなります（${whole.touched.slice(0, 8).join('、')}）。`,
          )}
        </p>
      )}
      {(d.changed.length > MAX || d.added.length > MAX || d.removed.length > MAX || (whole?.ignored.length ?? 0) > MAX) && <p className="small muted">{t(`Only the first ${MAX} of each list are shown.`, `各リストは最初の${MAX}件のみ表示しています。`)}</p>}
    </div>
  );
}

const day = (at: string) => (at ? at.slice(0, 10) : '');

/** One later version's change to a row: "v2 · Shawn · 2026-12-16 · note: Value 50 → 65". */
function EditLine({ e }: { e: RowEdit }) {
  return (
    <div className="spec-diff-line">
      <span className="muted small">{[`v${e.v}`, e.by, day(e.at), e.note && `“${e.note}”`].filter(Boolean).join(' · ')}:</span>{' '}
      {!e.before ? (
        <>
          {t('added', '追加')} <ins>{e.after?.v}</ins>
        </>
      ) : !e.after ? (
        <>
          {t('removed', '削除')} <del>{e.before.v}</del>
        </>
      ) : (
        e.fields.map((f) => (
          <span key={f} className="edit-field">
            {fieldName(f)} <del>{e.before![f] || '—'}</del> → <ins>{e.after![f] || '—'}</ins>{' '}
          </span>
        ))
      )}
    </div>
  );
}

/** What the upload has for a row the later versions changed. */
function Yours({ u, fields }: { u: Rec | null; fields: string[] }) {
  return (
    <div className="spec-diff-line small">
      <strong>{t('Your file: ', 'このファイル：')}</strong>
      {!u ? t('leaves this row out (it would be removed)', 'この行がありません（削除されます）') : fields.map((f) => `${fieldName(f)} ${u[f] || '—'}`).join(' · ') || label(u)}
    </div>
  );
}

const rowOf = (x: { live: Rec | null; uploaded: Rec | null; base?: Rec | null }) => x.live ?? x.uploaded ?? x.base ?? null;

function StaleBox({ stale, undoOk, setUndoOk }: { stale: Stale; undoOk: boolean; setUndoOk: (b: boolean) => void }) {
  if (stale.kind === 'none') return null;
  if (stale.kind === 'checking')
    return <p className="muted small">{stale.at ? t(`Checking the version history (version ${stale.at})…`, `版の履歴を確認中（版 ${stale.at}）…`) : t('Checking the version history…', '版の履歴を確認中…')}</p>;
  if (stale.kind === 'error')
    return (
      <div className="spec-amber" role="status">
        <strong>{t('The version history could not be checked, so check the changed rows carefully.', '版の履歴を確認できませんでした。変更された行を注意して確認してください。')}</strong>
        <span className="small">{stale.detail}</span>
      </div>
    );
  if (stale.kind === 'undo') {
    if (!stale.undos.length)
      return <p className="muted small">{t(`This file was made from version ${stale.from}. Nothing that ${range(stale.from, stale.to)} changed would be undone.`, `このファイルは版 ${stale.from} から作られています。${range(stale.from, stale.to)}の変更を元に戻してしまうものはありません。`)}</p>;
    return (
      <>
        <div className="spec-warn spec-undo" role="alert">
          <strong>
            {t(
              `This file was made from version ${stale.from}. Since then, ${range(stale.from, stale.to)} changed these rows, and your upload would undo those changes:`,
              `このファイルは版 ${stale.from} から作られています。その後、${range(stale.from, stale.to)}で次の行が変更されており、このアップロードはその変更を元に戻してしまいます：`,
            )}
          </strong>
          <ul className="undo-list">
            {stale.undos.slice(0, 100).map((u) => {
              const r = rowOf(u)!;
              const fields = [...new Set(u.edits.flatMap((e) => e.fields))];
              return (
                <li key={u.id}>
                  <span className="muted small">{u.id}</span> {r.m} · {label(r)}
                  {u.edits.map((e, i) => (
                    <EditLine key={i} e={e} />
                  ))}
                  <Yours u={u.uploaded} fields={fields} />
                </li>
              );
            })}
          </ul>
          {stale.undos.length > 100 && <p>{t(`…and ${stale.undos.length - 100} more.`, `…ほか ${stale.undos.length - 100} 件。`)}</p>}
          <p className="small">
            {t('Usually this means Claude was given an old Excel. Download the current Excel in step 1 and ask Claude again.', '多くの場合、Claude に古いExcelを渡しています。手順1で現在のExcelをダウンロードし、Claude にもう一度頼んでください。')}
          </p>
        </div>
        <label className="spec-anyway spec-undo-ok">
          <input type="checkbox" checked={undoOk} onChange={(e) => setUndoOk(e.target.checked)} />
          <span>{t('I want to undo those changes', 'これらの変更を元に戻します')}</span>
        </label>
      </>
    );
  }
  const head =
    stale.why === 'no-stamp'
      ? t("This file doesn't say which version it was made from, so check the changed rows carefully.", 'このファイルにはどの版から作られたかが書かれていません。変更された行を注意して確認してください。')
      : stale.why === 'too-old'
        ? t(`This file was made from version ${stale.from}, which is no longer kept (only the last 30 versions are), so check the changed rows carefully.`, `このファイルは版 ${stale.from} から作られていますが、その版はもう保存されていません（保存されるのは最新の30版）。変更された行を注意して確認してください。`)
        : t(`This file says it was made from version ${stale.from}, but the live version is ${stale.to}, so check the changed rows carefully.`, `このファイルは版 ${stale.from} から作られたとありますが、公開中の版は ${stale.to} です。変更された行を注意して確認してください。`);
  return (
    <div className="spec-amber" role="status">
      <strong>{head}</strong>
      {stale.recent.length > 0 && (
        <>
          <span className="small">{t(`Rows it changes that recent versions also changed (${stale.recent.length}):`, `最近の版でも変更されていた行（${stale.recent.length}件）：`)}</span>
          <ul className="undo-list">
            {stale.recent.slice(0, 100).map((x) => {
              const r = rowOf(x)!;
              const fields = [...new Set(x.edits.flatMap((e) => e.fields))];
              return (
                <li key={x.id}>
                  <span className="muted small">{x.id}</span> {r.m} · {label(r)}
                  {x.edits.map((e, i) => (
                    <EditLine key={i} e={e} />
                  ))}
                  <Yours u={x.uploaded} fields={fields} />
                </li>
              );
            })}
          </ul>
        </>
      )}
    </div>
  );
}

function Problems({ name, problems }: { name: string; problems: SheetProblem[] }) {
  return (
    <div className="spec-warn spec-problems" role="alert">
      <strong>{t(`${name} has ${problems.length} problem(s). Nothing was changed. Fix them in the file and upload it again.`, `${name} に問題が${problems.length}件あります。何も変更していません。ファイルを直して、もう一度アップロードしてください。`)}</strong>
      <ul className="problems-list">
        {problems.slice(0, 80).map((p, i) => (
          <li key={i}>
            <span className="problem-row">
              {t('Row', '行')} {p.row}
            </span>
            <span>{p.message}</span>
          </li>
        ))}
      </ul>
      {problems.length > 80 && <p>{t(`…and ${problems.length - 80} more.`, `…ほか ${problems.length - 80} 件。`)}</p>}
    </div>
  );
}

/** Note + Updated by: both required for every publish. */
function PublishFields({ note, setNote, name, setName }: { note: string; setNote: (s: string) => void; name: string; setName: (s: string) => void }) {
  return (
    <div className="spec-admin-fields">
      <label className="spec-admin-note">
        <span>{t('What changed, and why (kept with this version)', '変更内容と理由（この版に記録されます）')}</span>
        <input className="search" value={note} onChange={(e) => setNote(e.target.value)} placeholder={t('e.g. WT-100 weight corrected from the 2027 catalog', '例：WT-100の質量を2027年版カタログで修正')} />
      </label>
      <label className="spec-admin-note spec-admin-by">
        <span>{t('Updated by', '更新者')}</span>
        <input className="search" value={name} maxLength={100} onChange={(e) => setName(e.target.value)} placeholder={t('Your name', '氏名')} autoComplete="name" />
      </label>
    </div>
  );
}


/** Step classes: done, current or later; `neutral` keeps a step that can be started any time from looking unavailable. */
const stepClass = (n: number, at: number, neutral = false) => `step${n < at ? ' is-done' : n === at ? ' is-current' : neutral ? '' : ' is-later'}`;

function StepN({ n }: { n: number }) {
  return (
    <span className="step-n" aria-hidden="true">
      {n}
    </span>
  );
}

export default function SpecAdmin() {
  const [role, setRole] = useState<'sales' | 'editor' | null | undefined>(undefined);
  const [noApi, setNoApi] = useState(false);
  const [current, setCurrent] = useState<SpecData | null>(null);
  const [loading, setLoading] = useState(true);
  const [vers, setVers] = useState<VersionInfo[]>([]);
  const [err, setErr] = useState('');
  const [note, setNote] = useState('');
  const [name, setName] = useState(rememberedName);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<Done>(null);
  const [got, setGot] = useState(false); // the current Excel was downloaded in step 1
  const [full, setFull] = useState<Full>({ kind: 'idle' });
  const [fullFile, setFullFile] = useState<FullFile | null>(null);
  const [pdfs, setPdfs] = useState<PdfDoc[]>([]);
  const [pdfBusy, setPdfBusy] = useState('');
  const [anyway, setAnyway] = useState(false);
  const [stale, setStale] = useState<Stale>({ kind: 'none' });
  const [undoOk, setUndoOk] = useState(false);
  const staleRun = useRef(0);
  const doneRef = useRef<HTMLDivElement>(null);

  /** Load the session, versions and live data; `known` is the live data when the page already has it. */
  const refresh = useCallback(async (known?: SpecData) => {
    const s = await session();
    if (!s) {
      setNoApi(true);
      setRole(null);
      return;
    }
    setRole(s.role);
    if (s.role !== 'editor') return;
    const [load, list] = await Promise.all([known ? Promise.resolve({ state: 'ok' as const, data: known }) : fetchSpecs(), versions().catch(() => [])]);
    setVers(list);
    setCurrent(load.state === 'ok' ? load.data : load.state === 'empty' ? EMPTY : null);
    setLoading(false);
    if (load.state === 'error') setErr(load.detail);
  }, []);

  useEffect(() => {
    Promise.resolve().then(() => refresh());
    return onSessionChange(() => void refresh());
  }, [refresh]);

  // After a publish or rollback, show the result (the page may be scrolled down to the button).
  useEffect(() => {
    if (done) doneRef.current?.scrollIntoView({ behavior: 'auto', block: 'start' });
  }, [done]);

  const curV = vers[0]?.v ?? 0;
  const hasData = !!current && current.rows.length > 0;

  /** Compare the uploaded table with the live one, check new and changed rows against the PDFs, show the preview. */
  const evaluate = useCallback(
    (f: FullFile, docs: PdfDoc[]) => {
      if (!current) return;
      const today = localDate();
      const site = { ...SPEC_SITE, ...(current.site ?? {}) };
      const built = current.built ?? today;
      if (current.rows.length === 0) {
        // First load: the table as it is in the file.
        const base: SpecData = { cols: SHEET_COLS.map((c) => c.key), rows: f.recs.map((r) => SHEET_COLS.map((c) => r[c.key] ?? '')) };
        const next = { ...compile(base, f.recs, today, { trustGenerated: true }), site, built };
        setFull({ kind: 'preview', name: f.name, first: true, next, d: diff([], toRecords(next)), whole: null, checks: new Map() });
        return;
      }
      const pass = compileWhole(current, f.recs, { today });
      const checks = new Map<string, PdfCheck>();
      for (const r of pass.checkRows) checks.set(r.id, checkRow(r as never, pdfFor(r.d, docs)));
      const whole = compileWhole(current, f.recs, { today, checks });
      setAnyway(false);
      setFull({ kind: 'preview', name: f.name, first: false, next: { ...whole.next, site, built }, d: whole.d, whole, checks });
    },
    [current],
  );

  /** Would the upload undo edits published after the file's version? */
  const checkStale = async (f: FullFile, d: Diff) => {
    const run = ++staleRun.current;
    const set = (s: Stale) => run === staleRun.current && setStale(s);
    setUndoOk(false);
    if (!current || current.rows.length === 0 || !curV || f.stamp === curV) return set({ kind: 'none' });
    set({ kind: 'checking' });
    try {
      const liveMap = rowMap(current);
      const oldest = vers[vers.length - 1]?.v ?? curV;
      const progress = (v: number) => set({ kind: 'checking', at: v });
      if (f.stamp !== null && f.stamp < curV && f.stamp >= oldest) {
        const w = await walkVersions(f.stamp, vers, current, fetchVersion, progress);
        if (w) return set({ kind: 'undo', from: f.stamp, to: curV, undos: findUndos(w.base, liveMap, w.log, f.recs) });
      }
      const why = f.stamp === null ? 'no-stamp' : f.stamp > curV ? 'newer' : 'too-old';
      let recent: Recent[] = [];
      if (oldest < curV) {
        const w = await walkVersions(oldest, vers, current, fetchVersion, progress);
        if (w) recent = findRecent(d, w.log, liveMap, new Set(f.recs.map((r) => r.id).filter(Boolean)));
      }
      set({ kind: 'unknown', why, from: f.stamp, to: curV, recent });
    } catch (e) {
      set({ kind: 'error', detail: String(e) });
    }
  };

  const onFile = async (file: File) => {
    if (!current) return;
    setErr('');
    setDone(null);
    setFull({ kind: 'reading', name: file.name });
    setStale({ kind: 'none' });
    staleRun.current++;
    try {
      const sheets = await readSheets(file);
      const specs = sheets.find((s) => s.sheet.trim() === 'Specs') ?? sheets[0];
      const { recs, problems } = parseSheet(specs?.data ?? []);
      if (problems.length) {
        setFullFile(null);
        setFull({ kind: 'problems', name: file.name, problems });
        return;
      }
      const f: FullFile = { name: file.name, recs, stamp: readStamp(sheets) };
      setFullFile(f);
      const known = [...new Set(recs.map((r) => r.d).filter(Boolean))];
      const docs = pdfs.map((d) => (d.doc ? d : { ...d, doc: docFromFileName(d.file, known) }));
      setPdfs(docs);
      evaluate(f, docs);
      if (current.rows.length > 0) void checkStale(f, compileWhole(current, recs, { today: localDate() }).d);
    } catch (e) {
      setFull({ kind: 'idle' });
      setErr(t(`Could not read that file: ${String(e)}`, `ファイルを読み込めませんでした：${String(e)}`));
    }
  };

  const checkDocs = full.kind === 'preview' && full.whole ? [...new Set(full.whole.checkRows.map((r) => r.d).filter(Boolean))] : [];

  const onPdfs = async (files: File[]) => {
    if (EMBED || !files.length) return;
    setErr('');
    setPdfBusy(files.map((f) => f.name).join(', '));
    try {
      const docs = await loadPdfs(files, checkDocs, pdfs);
      setPdfs(docs);
      if (fullFile) evaluate(fullFile, docs);
    } catch (e) {
      setErr(t(`Could not read the PDF: ${String(e)}`, `PDFを読み込めませんでした：${String(e)}`));
    } finally {
      setPdfBusy('');
    }
  };

  const setPdfDoc = (file: string, doc: string) => {
    const docs = pdfs.map((d) => (d.file === file ? { ...d, doc } : d));
    setPdfs(docs);
    if (fullFile) evaluate(fullFile, docs);
  };

  const cancel = () => {
    staleRun.current++;
    setFull({ kind: 'idle' });
    setFullFile(null);
    setStale({ kind: 'none' });
  };

  // ---------------------------------------------------------------------------
  // Publish and roll back. Nothing is downloaded by itself: the success panel offers the new Excel.

  const doPublish = async (next: SpecData) => {
    const by = name.trim();
    setBusy(true);
    setErr('');
    const r = await publish(curV, note.trim(), { ...next, site: { ...SPEC_SITE, ...(next.site ?? {}) }, built: next.built ?? current?.built ?? localDate() }, by);
    setBusy(false);
    if (!r.ok) {
      setErr(
        r.error.startsWith('stale')
          ? t('Someone else published while you were working. Upload your file again: it is compared with the latest data.', '作業中に他の人が公開しました。ファイルをもう一度アップロードしてください（最新のデータと比較されます）。')
          : t(`Publishing failed: ${r.error}`, `公開に失敗しました：${r.error}`),
      );
      return;
    }
    rememberName(by);
    specsChanged();
    const published = { ...next, version: r.version.v, updated: r.version.at };
    setDone({ v: r.version, file: masterFileName(localDate(new Date(r.version.at)), r.version.v), data: published, note: note.trim() });
    setNote('');
    setGot(false);
    cancel();
    void refresh(published);
  };

  const doRollback = async (x: VersionInfo) => {
    const by = name.trim() || (window.prompt(t('Updated by (your name)', '更新者（氏名）'), '') ?? '').trim();
    if (!by) return;
    if (!window.confirm(t(`Make version ${x.v} current again?`, `版 ${x.v} を現在の版に戻しますか？`))) return;
    setName(by);
    setBusy(true);
    const info = await rollback(x.v, by);
    setBusy(false);
    if (!info) {
      setErr(t('Rollback failed.', '元に戻せませんでした。'));
      return;
    }
    rememberName(by);
    specsChanged();
    const data = await fetchVersion(info.v).catch(() => null);
    setDone(data ? { v: info, file: masterFileName(localDate(new Date(info.at)), info.v), data, note: info.note, rollback: x.v } : null);
    void refresh(data ?? undefined);
  };

  const title = (
    <div className="page-head">
      <h1>{t('Update spec data', '仕様データの更新')}</h1>
    </div>
  );

  if (role === undefined)
    return (
      <div className="wrap page spec-admin">
        {title}
        <p className="muted">{t('Loading…', '読み込み中…')}</p>
      </div>
    );

  if (noApi)
    return (
      <div className="wrap page spec-admin">
        {title}
        <p className="note">{t('This page only works on the Spec Search site itself, not in the offline file or the local preview.', 'このページは仕様検索のサイト上でのみ使えます（オフライン版やローカルのプレビューでは使えません）。')}</p>
      </div>
    );

  if (role !== 'editor')
    return (
      <div className="wrap page spec-admin gate">
        <SpecLogin editor onDone={() => void refresh()} />
      </div>
    );

  const ready = !!note.trim() && !!name.trim() && !busy;
  const when = (at: string) => new Date(at).toLocaleString(isJa() ? 'ja-JP' : 'en-US', { dateStyle: 'medium', timeStyle: 'short' });

  const fp = full.kind === 'preview' ? full : null;
  const changes = fp ? fp.d.added.length + fp.d.removed.length + fp.d.changed.length : 0;
  const checks = fp?.whole ? fp.whole.checkRows.map((r) => fp.checks.get(r.id)).filter((c): c is PdfCheck => !!c) : [];
  const warns = checks.filter((c) => c.mark === 'warn').length;
  const undos = stale.kind === 'undo' ? stale.undos.length : 0;
  const canPublish = !!fp && (fp.first || changes > 0);
  const blocked = !ready || (warns > 0 && !anyway) || stale.kind === 'checking' || (undos > 0 && !undoOk);
  const at = fp ? (canPublish ? 5 : 4) : full.kind === 'idle' && !got ? 1 : 2;

  return (
    <div className="wrap page spec-admin">
      <div className="page-head">
        <h1>{t('Update spec data', '仕様データの更新')}</h1>
        <p className="lead">
          {t('Upload the Excel that Claude updated. You see every change before it goes live, and any version can be brought back.', 'Claude が更新したExcelをアップロードします。公開前にすべての変更を確認でき、どの版にも戻せます。')}{' '}
          <Link className="text-link" to="/how-to-update">
            {t('How to update', '更新手順')}
          </Link>
        </p>
      </div>

      {err && (
        <p className="note spec-warn" role="alert">
          {err}
        </p>
      )}

      {done && (
        <div ref={doneRef} className="callout callout-ok spec-done" role="status">
          <p className="callout-title">
            <span className="callout-icon" aria-hidden="true">
              ✓
            </span>
            {done.rollback
              ? t(`Version ${done.v.v} (back to version ${done.rollback}) is live. Spec search shows it now.`, `版 ${done.v.v}（版 ${done.rollback} に戻したもの）を公開しました。仕様検索にすぐ反映されます。`)
              : t(`Published as version ${done.v.v}. Spec search shows it now.`, `版 ${done.v.v} として公開しました。仕様検索にすぐ反映されます。`)}
          </p>
          <p>
            {t(
              `Optional: download the new Excel "${done.file}" and save it in 01_Active of the shared folder (move the old one to 03_Backup). If you use a Claude Project, replace the Excel there too.`,
              `任意：新しいExcel「${done.file}」をダウンロードして共有フォルダの 01_Active に保存します（古いものは 03_Backup へ）。Claude のプロジェクトを使っている場合は、そこのExcelも入れ替えます。`,
            )}
          </p>
          <div className="btn-row">
            <button className="btn btn-sm btn-primary" onClick={() => void downloadMaster(done.data, done.v.v, { at: done.v.at, by: done.v.by, note: done.note })}>
              {t('Download the new Excel', '新しいExcelをダウンロード')}
            </button>
            <Link className="btn btn-sm btn-secondary" to="/">
              {t('Open Spec search', '仕様検索を開く')}
            </Link>
          </div>
        </div>
      )}

      <section className="card spec-admin-step spec-admin-main" aria-labelledby="flow-title">
        <div className="flow-head">
          <h2 id="flow-title">{t('Update the spec table', '仕様表を更新する')}</h2>
          {hasData && <p className="flow-live">{t(`Live now: version ${curV || '—'}, ${current.rows.length.toLocaleString()} values`, `公開中：版 ${curV || '—'}・${current.rows.length.toLocaleString()} 項目`)}</p>}
        </div>
        <ol className="steps">
          <li className={stepClass(1, at)}>
            <StepN n={1} />
            <div className="step-body">
              <h3 className="step-title">{t('Download the current Excel', '現在のExcelをダウンロード')}</h3>
              {hasData ? (
                <>
                  <p className="step-hint">
                    {t('Give it to Claude with the new manual — see ', '新しい取説と一緒に Claude に渡します（')}
                    <Link className="text-link" to="/how-to-update">
                      {t('How to update', '更新手順')}
                    </Link>
                    {t('.', '）。')}
                  </p>
                  <div className="btn-row">
                    <button
                      className="btn btn-sm btn-secondary"
                      onClick={() => {
                        setGot(true);
                        void downloadMaster(current, curV, { at: vers[0]?.at, by: vers[0]?.by, note: vers[0]?.note });
                      }}
                    >
                      {t(`Download (version ${curV || '—'})`, `ダウンロード（版 ${curV || '—'}）`)}
                    </button>
                  </div>
                </>
              ) : (
                <p className="step-hint">
                  {current
                    ? t('No data yet. Upload the master Excel in step 2.', 'まだデータがありません。手順2でマスターのExcelをアップロードしてください。')
                    : loading
                      ? t('Loading…', '読み込み中…')
                      : t('The current data could not be loaded.', '現在のデータを読み込めませんでした。')}
                </p>
              )}
            </div>
          </li>
          <li className={stepClass(2, at, true)}>
            <StepN n={2} />
            <div className="step-body">
              <h3 className="step-title">{t('Upload the updated Excel', '更新したExcelをアップロード')}</h3>
              <label className="file-field">
                <span className="step-hint">{t('The complete Excel file (.xlsx) that Claude returned.', 'Claude が返したExcelファイル（.xlsx、全行入り）。')}</span>
                <input
                  type="file"
                  accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                  disabled={!current || full.kind === 'reading' || busy}
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    e.target.value = '';
                    if (f) void onFile(f);
                  }}
                />
              </label>
              {full.kind === 'reading' && <p className="muted small">{t(`Reading ${full.name}…`, `${full.name} を読み込み中…`)}</p>}
              {fp && (
                <p className="file-chosen">
                  {fp.name}
                  {fullFile && !fp.first && <span className="muted small"> · {fullFile.stamp !== null ? t(`made from version ${fullFile.stamp}`, `版 ${fullFile.stamp} から作成`) : t('no version stamp', '版の記載なし')}</span>}
                </p>
              )}
              {full.kind === 'problems' && <Problems name={full.name} problems={full.problems} />}
            </div>
          </li>
          <li className={`${stepClass(3, at, true)} is-optional`}>
            <StepN n={3} />
            <div className="step-body">
              <PdfStep pdfs={pdfs} busy={pdfBusy} docs={checkDocs} disabled={!current || busy} onFiles={(fs) => void onPdfs(fs)} onDoc={setPdfDoc} notIn={{ en: 'is not cited by a new or changed row.', ja: 'は新しい行・変更した行にありません。' }} />
            </div>
          </li>
          <li className={stepClass(4, at)}>
            <StepN n={4} />
            <div className="step-body">
              <h3 className="step-title">{t('Check the changes', '変更内容を確認')}</h3>
              {!fp ? (
                <p className="step-hint">{t('Every row that differs from the live table is listed here.', '現在の表と違う行がすべてここに表示されます。')}</p>
              ) : fp.first ? (
                <p>{t(`First load: ${fp.next.rows.length.toLocaleString()} values.`, `初回登録：${fp.next.rows.length.toLocaleString()}項目。`)}</p>
              ) : (
                <>
                  <StaleBox stale={stale} undoOk={undoOk} setUndoOk={setUndoOk} />
                  {changes === 0 && !fp.whole?.ignored.length ? (
                    <p className="muted">{t('No changes compared with the live table.', '現在の表から変更はありません。')}</p>
                  ) : (
                    <>
                      <CheckSummary total={t(`${shownChanged(fp.d, fp.whole).length} changed · ${fp.d.added.length} added · ${fp.d.removed.length} removed`, `変更 ${shownChanged(fp.d, fp.whole).length}・追加 ${fp.d.added.length}・削除 ${fp.d.removed.length}`)} checks={checks} />
                      <DiffList d={fp.d} whole={fp.whole} checks={fp.checks} />
                    </>
                  )}
                </>
              )}
            </div>
          </li>
          <li className={stepClass(5, at)}>
            <StepN n={5} />
            <div className="step-body">
              <h3 className="step-title">{t('Publish', '公開')}</h3>
              {!canPublish ? (
                <p className="step-hint">{t('Write what changed and your name, then publish.', '変更内容と氏名を書いて公開します。')}</p>
              ) : (
                <>
                  <PublishFields note={note} setNote={setNote} name={name} setName={setName} />
                  {warns > 0 && (
                    <label className="spec-anyway">
                      <input type="checkbox" checked={anyway} onChange={(e) => setAnyway(e.target.checked)} />
                      <span>{t(`${warns} value(s) were not found on their PDF page (⚠). I have looked at the page and want to publish anyway.`, `${warns}件の値がPDFのページで確認できませんでした（⚠）。ページを確認したうえで公開します。`)}</span>
                    </label>
                  )}
                  <div className="btn-row">
                    <button className="btn btn-primary" disabled={blocked} onClick={() => void doPublish(fp!.next)}>
                      {busy ? t('Publishing…', '公開中…') : t('Publish', '公開する')}
                    </button>
                    <button className="btn btn-secondary" onClick={cancel}>
                      {t('Cancel', 'キャンセル')}
                    </button>
                  </div>
                  {blocked && !busy && (
                    <p className="small muted step-after">
                      {!ready
                        ? t('Fill in the note and Updated by to publish.', '公開するには変更内容と更新者を入力してください。')
                        : stale.kind === 'checking'
                          ? t('Wait until the version history has been checked.', '版の履歴の確認が終わるまでお待ちください。')
                          : undos > 0 && !undoOk
                            ? t('Tick "I want to undo those changes" to publish anyway.', '公開するには「これらの変更を元に戻します」にチェックしてください。')
                            : t('Tick the box above to publish ⚠ rows.', '⚠ の行を公開するには上のチェックを入れてください。')}
                    </p>
                  )}
                </>
              )}
            </div>
          </li>
        </ol>
      </section>

      {vers.length > 0 && (
        <div className="admin-more">
          <section className="admin-panel spec-admin-versions" aria-labelledby="ver-title">
            <h2 id="ver-title">{t('Version history', '版の履歴')}</h2>
            <p className="small muted">{t('"Roll back to this" makes an earlier version current again, as a new version. Your name is recorded.', '「この版に戻す」で前の版が新しい版として現在の版になります。更新者の名前が記録されます。')}</p>
            <table className="data-table spec-versions-table">
              <thead>
                <tr>
                  <th scope="col">{t('Version', '版')}</th>
                  <th scope="col">{t('Date', '日時')}</th>
                  <th scope="col">{t('Updated by', '更新者')}</th>
                  <th scope="col">{t('Note', '内容')}</th>
                  <th scope="col" className="num">
                    {t('Values', '項目数')}
                  </th>
                  <th scope="col">
                    <span className="visually-hidden">{t('Roll back', '元に戻す')}</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {vers.map((x, i) => (
                  <tr key={x.v} className={i === 0 ? 'is-current' : undefined}>
                    <td className="vt-v">v{x.v}</td>
                    <td className="vt-date">{when(x.at)}</td>
                    <td className="vt-by">{x.by || '—'}</td>
                    <td className="vt-note">{x.note}</td>
                    <td className="vt-rows num">{x.rows.toLocaleString()}</td>
                    <td className="vt-act">
                      {i === 0 ? (
                        <span className="tag tag-live">{t('current', '現在')}</span>
                      ) : (
                        <button className="btn-quiet" disabled={busy} onClick={() => void doRollback(x)}>
                          {t('Roll back to this', 'この版に戻す')}
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        </div>
      )}
    </div>
  );
}
