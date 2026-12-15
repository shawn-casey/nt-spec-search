import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import SpecLogin from '../components/SpecLogin';
import { SPEC_SITE } from '../data/specSite';
import { isJa, t } from '../i18n';
import { applyChanges, CHANGE_SHEET, machinesOf, masterFileName, parseChangeSheet, type Applied, type ApplyResult, type ChangeNote, type ChangeRow, type RowCheckResult } from '../lib/changeSheet';
import { downloadMachineRows, downloadMaster, downloadTemplate, localDate } from '../lib/excelFiles';
import { checkRow, docFromFileName, pdfFor, type PdfCheck, type PdfDoc } from '../lib/pdfCheck';
import { fetchSpecs, onSessionChange, publish, rememberedName, rememberName, rollback, session, specsChanged, versions, type VersionInfo } from '../lib/specData';
import { compile, diff, ensureIds, parseSheet, SHEET_COLS, toRecords, type Diff, type Rec, type SheetProblem, type SpecData } from '../lib/specSheet';

const EMBED = import.meta.env.VITE_SPECS_EMBED === '1';
const EMPTY: SpecData = { cols: [], rows: [] };

type Sheet =
  | { kind: 'idle' }
  | { kind: 'reading'; name: string }
  | { kind: 'problems'; name: string; problems: SheetProblem[]; notes: ChangeNote[] }
  | { kind: 'preview'; name: string; result: ApplyResult; checks: Map<number, PdfCheck> };

type Full = { kind: 'idle' } | { kind: 'reading'; name: string } | { kind: 'problems'; name: string; problems: SheetProblem[] } | { kind: 'preview'; name: string; next: SpecData; d: Diff; first: boolean };

type Done = { v: VersionInfo; file: string; data: SpecData; note: string } | null;

const fieldName = (k: string) => SHEET_COLS.find((c) => c.key === k)?.[isJa() ? 'ja' : 'en'] ?? k;
const label = (r: Rec) => [r.l === 'ja' ? 'JA' : 'EN', r.e, r.g, r.i, r.o].filter(Boolean).join(' · ');
const actionName = (a: Applied['action']) => (a === 'change' ? t('Change', '変更') : a === 'add' ? t('Add', '追加') : t('Remove', '削除'));

async function readTable(file: File, sheet: string): Promise<unknown[][]> {
  const { readSheet } = await import('read-excel-file/browser');
  try {
    return (await readSheet(file, sheet)) as unknown[][];
  } catch {
    return (await readSheet(file)) as unknown[][];
  }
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

/** The change sheet's rows, by machine: before -> after, with the PDF check. */
function ChangePreview({ result, checks }: { result: ApplyResult; checks: Map<number, PdfCheck> }) {
  const machines = [...new Set(result.applied.map((a) => a.machine))];
  return (
    <div className="spec-preview">
      {machines.map((m) => {
        const list = result.applied.filter((a) => a.machine === m);
        const n = (k: Applied['action']) => list.filter((a) => a.action === k).length;
        return (
          <section key={m}>
            <h3>
              {m}{' '}
              <span className="muted small">
                {[n('change') && t(`${n('change')} changed`, `変更 ${n('change')}`), n('add') && t(`${n('add')} added`, `追加 ${n('add')}`), n('remove') && t(`${n('remove')} removed`, `削除 ${n('remove')}`)].filter(Boolean).join(' · ')}
              </span>
            </h3>
            <table className="spec-table spec-preview-table">
              <thead>
                <tr>
                  <th scope="col" title={t('PDF check', 'PDF照合')}>
                    PDF
                  </th>
                  <th scope="col">{t('Row', '行')}</th>
                  <th scope="col">{t('Action', '操作')}</th>
                  <th scope="col">{t('Spec', '仕様')}</th>
                  <th scope="col">{t('Before → after', '変更前 → 変更後')}</th>
                </tr>
              </thead>
              <tbody>
                {list.map((a) => {
                  const c = checks.get(a.row);
                  const r = a.after ?? a.before!;
                  return (
                    <tr key={a.row} className={c?.mark === 'warn' ? 'is-warn' : undefined}>
                      <td>
                        <Mark c={c} />
                      </td>
                      <td className="muted small">{a.row}</td>
                      <td>
                        <span className={`spec-act is-${a.action}`}>{actionName(a.action)}</span>
                        <div className="muted small">{a.id}</div>
                      </td>
                      <td>
                        {label(r)}
                        <div className="muted small">
                          {r.d} p.{r.p}
                        </div>
                      </td>
                      <td>
                        {a.action === 'change' &&
                          a.fields.map((f) => (
                            <div key={f} className="spec-diff-line">
                              <span className="muted small">{fieldName(f)}</span> <del>{a.before![f] || '—'}</del> → <ins>{a.after![f] || '—'}</ins>
                            </div>
                          ))}
                        {a.action === 'add' && (
                          <>
                            <ins>{r.v}</ins> {r.u}
                            {r.r && <span className="muted small"> · {r.r}</span>}
                            {a.after!.s === '2x' && <div className="muted small">{t('Checked against the PDF: marked as read twice (2x)', 'PDFと照合済み：2通りで読み取り（2x）として登録')}</div>}
                          </>
                        )}
                        {a.action === 'remove' && (
                          <>
                            <del>{r.v}</del> {r.u}
                          </>
                        )}
                        {c?.mark === 'warn' && <div className="spec-warn-text small">{t(c.why.en, c.why.ja)}</div>}
                        {(a.why || a.by) && <div className="muted small">{[a.why, a.by].filter(Boolean).join(' — ')}</div>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </section>
        );
      })}
      {result.touched.length > 0 && (
        <p className="small muted">
          {t(
            `Also updated automatically: ${result.touched.length} row(s) in the other-language manual no longer count as "same in both manuals" (${result.touched.slice(0, 8).join(', ')}).`,
            `自動で更新：他言語の取説の ${result.touched.length} 行は「両方の取説で同じ値」ではなくなります（${result.touched.slice(0, 8).join('、')}）。`,
          )}
        </p>
      )}
    </div>
  );
}

function DiffList({ d }: { d: Diff }) {
  const MAX = 150;
  return (
    <div className="spec-diff">
      {d.changed.length > 0 && (
        <section>
          <h3>{t(`Changed (${d.changed.length})`, `変更（${d.changed.length}件）`)}</h3>
          <ul>
            {d.changed.slice(0, MAX).map(({ before, after, fields }) => (
              <li key={after.id}>
                <span className="muted small">{after.id}</span> {after.m} · {label(after)}
                {fields.map((f) => (
                  <div key={f} className="spec-diff-line">
                    <span className="muted small">{fieldName(f)}</span> <del>{before[f] || '—'}</del> → <ins>{after[f] || '—'}</ins>
                  </div>
                ))}
              </li>
            ))}
          </ul>
        </section>
      )}
      {d.added.length > 0 && (
        <section>
          <h3>{t(`Added (${d.added.length})`, `追加（${d.added.length}件）`)}</h3>
          <ul>
            {d.added.slice(0, MAX).map((r, i) => (
              <li key={i}>
                {r.m} · {label(r)}: <ins>{r.v}</ins> {r.u} <span className="muted small">{r.d} p.{r.p}</span>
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
      {(d.changed.length > MAX || d.added.length > MAX || d.removed.length > MAX) && <p className="small muted">{t(`Only the first ${MAX} of each list are shown.`, `各リストは最初の${MAX}件のみ表示しています。`)}</p>}
    </div>
  );
}

function Problems({ name, problems, notes = [] }: { name: string; problems: SheetProblem[]; notes?: ChangeNote[] }) {
  return (
    <div className="spec-warn" role="alert">
      <strong>{t(`${name} has ${problems.length} problem(s). Nothing was changed. Fix them in the file and upload it again.`, `${name} に問題が${problems.length}件あります。何も変更していません。ファイルを直して、もう一度アップロードしてください。`)}</strong>
      <ul>
        {problems.slice(0, 80).map((p, i) => (
          <li key={i}>
            {t('Row', '行')} {p.row}: {p.message}
          </li>
        ))}
      </ul>
      {problems.length > 80 && <p>{t(`…and ${problems.length - 80} more.`, `…ほか ${problems.length - 80} 件。`)}</p>}
      {notes.length > 0 && (
        <ul className="muted">
          {notes.map((n, i) => (
            <li key={i}>{n.message}</li>
          ))}
        </ul>
      )}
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

export default function SpecAdmin() {
  const [role, setRole] = useState<'sales' | 'editor' | null | undefined>(undefined);
  const [noApi, setNoApi] = useState(false);
  const [current, setCurrent] = useState<SpecData | null>(null);
  const [vers, setVers] = useState<VersionInfo[]>([]);
  const [err, setErr] = useState('');
  const [note, setNote] = useState('');
  const [name, setName] = useState(rememberedName);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<Done>(null);
  // change sheet
  const [sheet, setSheet] = useState<Sheet>({ kind: 'idle' });
  const [parsed, setParsed] = useState<{ name: string; rows: ChangeRow[]; notes: ChangeNote[] } | null>(null);
  const [pdfs, setPdfs] = useState<PdfDoc[]>([]);
  const [pdfBusy, setPdfBusy] = useState('');
  const [anyway, setAnyway] = useState(false);
  // whole table (advanced)
  const [full, setFull] = useState<Full>({ kind: 'idle' });
  const [machine, setMachine] = useState('');
  const sheetInput = useRef<HTMLInputElement>(null);

  const refresh = useCallback(async () => {
    const s = await session();
    if (!s) {
      setNoApi(true);
      setRole(null);
      return;
    }
    setRole(s.role);
    if (s.role !== 'editor') return;
    const [load, list] = await Promise.all([fetchSpecs(), versions().catch(() => [])]);
    setVers(list);
    setCurrent(load.state === 'ok' ? load.data : load.state === 'empty' ? EMPTY : null);
    if (load.state === 'error') setErr(load.detail);
  }, []);

  useEffect(() => {
    Promise.resolve().then(refresh);
    return onSessionChange(() => void refresh());
  }, [refresh]);

  const curV = vers[0]?.v ?? 0;
  const machines = current ? machinesOf(current) : [];

  /** Apply the parsed sheet, check its rows against the PDFs, and show the preview. */
  const evaluate = useCallback(
    (p: { name: string; rows: ChangeRow[]; notes: ChangeNote[] }, docs: PdfDoc[]) => {
      if (!current) return;
      const today = localDate();
      const first = applyChanges(current, p.rows, { today });
      const notes = [...p.notes, ...first.notes];
      if (first.problems.length) {
        setSheet({ kind: 'problems', name: p.name, problems: first.problems, notes });
        return;
      }
      const checks = new Map<number, PdfCheck>();
      for (const a of first.applied) if (a.after && (a.action === 'add' || a.action === 'change')) checks.set(a.row, checkRow(a.after as never, pdfFor(a.after.d, docs)));
      const result = applyChanges(current, p.rows, { today, checks: checks as Map<number, RowCheckResult> });
      setAnyway(false);
      setSheet({ kind: 'preview', name: p.name, result: { ...result, notes }, checks });
    },
    [current],
  );

  const onSheet = async (file: File) => {
    setErr('');
    setDone(null);
    setSheet({ kind: 'reading', name: file.name });
    try {
      const p = parseChangeSheet(await readTable(file, CHANGE_SHEET));
      if (p.problems.length) {
        setParsed(null);
        setSheet({ kind: 'problems', name: file.name, problems: p.problems, notes: p.notes });
        return;
      }
      const next = { name: file.name, rows: p.rows, notes: p.notes };
      setParsed(next);
      // PDFs attached before the sheet: their manual number may only now be known
      const known = [...new Set(p.rows.map((r) => r.f.d).filter(Boolean))];
      const docs = pdfs.map((d) => (d.doc ? d : { ...d, doc: docFromFileName(d.file, known) }));
      setPdfs(docs);
      evaluate(next, docs);
    } catch (e) {
      setSheet({ kind: 'idle' });
      setErr(t(`Could not read that file: ${String(e)}`, `ファイルを読み込めませんでした：${String(e)}`));
    }
  };

  const onPdfs = async (files: File[]) => {
    if (EMBED || !files.length) return;
    setErr('');
    setPdfBusy(files.map((f) => f.name).join(', '));
    try {
      const { readPdfFile } = await import('../lib/pdfLoad');
      const known = [...new Set((parsed?.rows ?? []).map((r) => r.f.d).filter(Boolean))];
      const read: PdfDoc[] = [];
      for (const f of files) read.push(await readPdfFile(f, known));
      const docs = [...pdfs.filter((d) => !read.some((x) => x.file === d.file)), ...read];
      setPdfs(docs);
      if (parsed) evaluate(parsed, docs);
    } catch (e) {
      setErr(t(`Could not read the PDF: ${String(e)}`, `PDFを読み込めませんでした：${String(e)}`));
    } finally {
      setPdfBusy('');
    }
  };

  const setPdfDoc = (file: string, doc: string) => {
    const docs = pdfs.map((d) => (d.file === file ? { ...d, doc } : d));
    setPdfs(docs);
    if (parsed) evaluate(parsed, docs);
  };

  const onFull = async (file: File) => {
    if (!current) return;
    setErr('');
    setDone(null);
    setFull({ kind: 'reading', name: file.name });
    try {
      const { recs, problems } = parseSheet(await readTable(file, 'Specs'));
      if (problems.length) {
        setFull({ kind: 'problems', name: file.name, problems });
        return;
      }
      const first = current.rows.length === 0;
      const base: SpecData = first ? { cols: SHEET_COLS.map((c) => c.key), rows: recs.map((r) => SHEET_COLS.map((c) => r[c.key] ?? '')) } : current;
      const next = { ...compile(base, recs, localDate()), site: { ...SPEC_SITE, ...(current.site ?? {}) }, built: current.built ?? localDate() };
      const d = diff(first ? [] : ensureIds(toRecords(current)), toRecords(next));
      setFull({ kind: 'preview', name: file.name, next, d, first });
    } catch (e) {
      setFull({ kind: 'idle' });
      setErr(t(`Could not read that file: ${String(e)}`, `ファイルを読み込めませんでした：${String(e)}`));
    }
  };

  const doPublish = async (next: SpecData, after: () => void) => {
    const by = name.trim();
    setBusy(true);
    setErr('');
    const r = await publish(curV, note.trim(), { ...next, site: { ...SPEC_SITE, ...(next.site ?? {}) }, built: next.built ?? current?.built ?? localDate() }, by);
    setBusy(false);
    if (!r.ok) {
      setErr(
        r.error.startsWith('stale')
          ? t('Someone else published while you were working. Upload your change sheet again: it is applied to the latest data.', '作業中に他の人が公開しました。変更シートをもう一度アップロードしてください（最新のデータに適用されます）。')
          : t(`Publishing failed: ${r.error}`, `公開に失敗しました：${r.error}`),
      );
      return;
    }
    rememberName(by);
    specsChanged();
    const file = masterFileName(localDate(new Date(r.version.at)), r.version.v);
    const published = { ...next, version: r.version.v, updated: r.version.at };
    setDone({ v: r.version, file, data: published, note: note.trim() });
    setNote('');
    after();
    void refresh();
    // The new master for 01_Active
    await downloadMaster(published, r.version.v, { at: r.version.at, by, note: note.trim() }).catch(() => {});
  };

  if (role === undefined) return <p className="muted">{t('Loading…', '読み込み中…')}</p>;

  if (noApi)
    return (
      <div className="wrap spec-admin">
        <h1>{t('Update spec data', '仕様データの更新')}</h1>
        <p className="note">{t('This page only works on the Spec Search site itself, not in the offline file or the local preview.', 'このページは仕様検索のサイト上でのみ使えます（オフライン版やローカルのプレビューでは使えません）。')}</p>
      </div>
    );

  if (role !== 'editor')
    return (
      <div className="wrap spec-admin">
        <h1>{t('Update spec data', '仕様データの更新')}</h1>
        <SpecLogin editor onDone={() => void refresh()} />
      </div>
    );

  const preview = sheet.kind === 'preview' ? sheet : null;
  const warns = preview ? preview.result.applied.filter((a) => preview.checks.get(a.row)?.mark === 'warn').length : 0;
  const counts = preview
    ? (['ok', 'warn', 'none'] as const).map((k) => [...preview.checks.values()].filter((c) => c.mark === k).length)
    : [0, 0, 0];
  const ready = !!note.trim() && !!name.trim() && !busy;
  const sheetDocs = [...new Set((parsed?.rows ?? []).map((r) => r.f.d).filter(Boolean))];

  return (
    <div className="wrap spec-admin">
      <div className="page-head">
        <h1>{t('Update spec data', '仕様データの更新')}</h1>
        <p className="lead">
          {t('Changes go in through a change sheet: a small Excel file with one row per change. You see every change before it goes live, and every version can be rolled back.', '変更は「変更シート」（1行に1つの変更を書く小さなExcel）で行います。公開前にすべての変更を確認でき、どの版にも戻せます。')}{' '}
          <Link to="/how-to-update">{t('How to update', '更新手順')}</Link>
        </p>
      </div>

      {err && (
        <p className="note spec-warn" role="alert">
          {err}
        </p>
      )}

      {done && (
        <div className="note spec-done" role="status">
          <p>
            <strong>{t(`Published as version ${done.v.v}. Spec search shows it now.`, `版 ${done.v.v} として公開しました。仕様検索にすぐ反映されます。`)}</strong> <Link to="/">{t('Open Spec search', '仕様検索を開く')}</Link>
          </p>
          <p>
            {t(`The new master "${done.file}" has been downloaded. Put it in 01_Active and move the old master into 04_Backup. Keep the change sheet in 03_Change sheets.`, `新しいマスター「${done.file}」をダウンロードしました。01_Active に入れ、古いマスターは 04_Backup に移してください。変更シートは 03_Change sheets に保存します。`)}
          </p>
          <button className="btn btn-sm btn-secondary" onClick={() => void downloadMaster(done.data, done.v.v, { at: done.v.at, by: done.v.by, note: done.note })}>
            {t('Download it again', 'もう一度ダウンロード')}
          </button>
        </div>
      )}

      <section className="card card-pad spec-admin-step spec-admin-main">
        <h2>{t('Apply a change sheet', '変更シートを適用')}</h2>
        <div className="spec-admin-files">
          <label>
            <span>{t('1. Change sheet (.xlsx)', '1. 変更シート（.xlsx）')}</span>
            <input
              ref={sheetInput}
              type="file"
              accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
              disabled={!current || sheet.kind === 'reading' || busy}
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = '';
                if (f) void onSheet(f);
              }}
            />
          </label>
          <label>
            <span>{t('2. Manual PDFs, to check the values (optional)', '2. 値の照合に使う取説のPDF（任意）')}</span>
            <input
              type="file"
              accept=".pdf,application/pdf"
              multiple
              disabled={!current || EMBED || busy}
              onChange={(e) => {
                const fs = [...(e.target.files ?? [])];
                e.target.value = '';
                void onPdfs(fs);
              }}
            />
          </label>
        </div>
        {pdfBusy && <p className="muted small">{t(`Reading ${pdfBusy}…`, `${pdfBusy} を読み込み中…`)}</p>}
        {pdfs.length > 0 && (
          <ul className="spec-admin-pdfs small">
            {pdfs.map((d) => (
              <li key={d.file}>
                {d.file} · {d.pages.length} {t('pages', 'ページ')} ·{' '}
                {d.doc && sheetDocs.includes(d.doc) ? (
                  <span>{t(`checks rows of ${d.doc}`, `${d.doc} の行を照合`)}</span>
                ) : (
                  <label>
                    {d.doc ? t(`${d.doc} is not in the change sheet. Use it for: `, `${d.doc} は変更シートにありません。照合する資料：`) : t('Which document is this? ', 'どの資料ですか？ ')}
                    <select value={sheetDocs.includes(d.doc) ? d.doc : ''} onChange={(e) => setPdfDoc(d.file, e.target.value)}>
                      <option value="">—</option>
                      {sheetDocs.map((x) => (
                        <option key={x}>{x}</option>
                      ))}
                    </select>
                  </label>
                )}
              </li>
            ))}
          </ul>
        )}
        {sheet.kind === 'reading' && <p className="muted">{t(`Reading ${sheet.name}…`, `${sheet.name} を読み込み中…`)}</p>}
        {sheet.kind === 'problems' && <Problems name={sheet.name} problems={sheet.problems} notes={sheet.notes} />}
        {preview && (
          <>
            <h3 className="spec-admin-sub">{t(`3. Check the changes in ${preview.name}`, `3. ${preview.name} の変更を確認`)}</h3>
            {preview.result.applied.length === 0 ? (
              <p className="muted">{t('This sheet changes nothing.', 'このシートで変わるものはありません。')}</p>
            ) : (
              <>
                <p className="spec-admin-summary">
                  {t(`${preview.result.applied.length} change(s). PDF check: `, `${preview.result.applied.length}件の変更。PDF照合：`)}
                  <span className="spec-mark is-ok">✓</span> {counts[0]} {t('found on the page', 'ページで確認')} · <span className="spec-mark is-warn">⚠</span> {counts[1]} {t('not found', '未確認')} · <span className="spec-mark is-none">–</span> {counts[2]} {t('no PDF', 'PDFなし')}
                </p>
                <ChangePreview result={preview.result} checks={preview.checks} />
              </>
            )}
            {preview.result.notes.length > 0 && (
              <ul className="small muted">
                {preview.result.notes.map((n, i) => (
                  <li key={i}>
                    {n.row > 0 && `${t('Row', '行')} ${n.row}: `}
                    {n.message}
                  </li>
                ))}
              </ul>
            )}
            {preview.result.applied.length > 0 && preview.result.next && (
              <>
                <h3 className="spec-admin-sub">{t('4. Publish', '4. 公開')}</h3>
                <PublishFields note={note} setNote={setNote} name={name} setName={setName} />
                {warns > 0 && (
                  <label className="spec-anyway">
                    <input type="checkbox" checked={anyway} onChange={(e) => setAnyway(e.target.checked)} />{' '}
                    {t(`${warns} value(s) were not found on their PDF page (⚠). I have looked at the page and want to publish anyway.`, `${warns}件の値がPDFのページで確認できませんでした（⚠）。ページを確認したうえで公開します。`)}
                  </label>
                )}
                <div className="btn-row">
                  <button className="btn btn-primary" disabled={!ready || (warns > 0 && !anyway)} onClick={() => void doPublish(preview.result.next!, () => setSheet({ kind: 'idle' }))}>
                    {busy ? t('Publishing…', '公開中…') : t('Publish', '公開する')}
                  </button>
                  <button
                    className="btn btn-secondary"
                    onClick={() => {
                      setSheet({ kind: 'idle' });
                      setParsed(null);
                    }}
                  >
                    {t('Cancel', 'キャンセル')}
                  </button>
                </div>
                {!ready && !busy && <p className="small muted">{t('Fill in the note and Updated by to publish.', '公開するには変更内容と更新者を入力してください。')}</p>}
              </>
            )}
          </>
        )}
      </section>

      <section className="card card-pad spec-admin-step">
        <h2>{t('Current data and downloads', '現在のデータとダウンロード')}</h2>
        {current && current.rows.length > 0 ? (
          <p>
            {t('Version', '版')} {curV || '—'} · {current.rows.length.toLocaleString()} {t('values', '項目')} · {machines.length} {t('machines', '機種')}
            {vers[0] && (
              <span className="muted">
                {' '}
                · {new Date(vers[0].at).toLocaleString(isJa() ? 'ja-JP' : 'en-US')} · {vers[0].by || '—'} · {vers[0].note}
              </span>
            )}
          </p>
        ) : (
          <p className="muted">{t('No data yet. Load the master Excel under "Replace the whole table" below.', 'まだデータがありません。下の「表全体を置き換える」でマスターのExcelを読み込んでください。')}</p>
        )}
        <div className="btn-row">
          <button className="btn btn-sm btn-secondary" onClick={() => void downloadTemplate()}>
            {t('Download the change-sheet template', '変更シートのテンプレートをダウンロード')}
          </button>
          {current && current.rows.length > 0 && (
            <button className="btn btn-sm btn-secondary" onClick={() => void downloadMaster(current, curV, { at: vers[0]?.at, by: vers[0]?.by, note: vers[0]?.note })}>
              {t('Download the master Excel', 'マスターのExcelをダウンロード')}
            </button>
          )}
        </div>
        {machines.length > 0 && (
          <div className="spec-admin-machine">
            <select className="search" value={machine} onChange={(e) => setMachine(e.target.value)} aria-label={t('Machine', '機種')}>
              <option value="">{t('Choose a machine…', '機種を選ぶ…')}</option>
              {machines.map((m) => (
                <option key={m}>{m}</option>
              ))}
            </select>
            <button className="btn btn-sm btn-secondary" disabled={!machine} onClick={() => current && void downloadMachineRows(current, machine)}>
              {t("Download this machine's rows", 'この機種の行をダウンロード')}
            </button>
          </div>
        )}
      </section>

      <details className="card card-pad spec-admin-step spec-admin-advanced" open={!current || current.rows.length === 0 || full.kind !== 'idle'}>
        <summary>{t('Replace the whole table (advanced)', '表全体を置き換える（上級者向け）')}</summary>
        <p className="small muted">
          {t('For the first load, or a change across the whole table. Upload a complete master Excel; every row in it replaces the current table.', '初回の読み込みや、表全体にわたる変更に使います。完全なマスターExcelをアップロードすると、その内容で現在の表を置き換えます。')}
        </p>
        <input
          type="file"
          accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
          disabled={!current || full.kind === 'reading' || busy}
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = '';
            if (f) void onFull(f);
          }}
        />
        {full.kind === 'reading' && <p className="muted">{t(`Reading ${full.name}…`, `${full.name} を読み込み中…`)}</p>}
        {full.kind === 'problems' && <Problems name={full.name} problems={full.problems} />}
        {full.kind === 'preview' && (
          <>
            {full.first ? (
              <p>{t(`First load: ${full.next.rows.length.toLocaleString()} values.`, `初回登録：${full.next.rows.length.toLocaleString()}項目。`)}</p>
            ) : !full.d.added.length && !full.d.removed.length && !full.d.changed.length ? (
              <p className="muted">{t('No changes compared with the current data.', '現在のデータから変更はありません。')}</p>
            ) : (
              <DiffList d={full.d} />
            )}
            {(full.first || full.d.added.length + full.d.removed.length + full.d.changed.length > 0) && (
              <>
                <PublishFields note={note} setNote={setNote} name={name} setName={setName} />
                <div className="btn-row">
                  <button className="btn btn-primary" disabled={!ready} onClick={() => void doPublish(full.next, () => setFull({ kind: 'idle' }))}>
                    {busy ? t('Publishing…', '公開中…') : t('Publish', '公開する')}
                  </button>
                  <button className="btn btn-secondary" onClick={() => setFull({ kind: 'idle' })}>
                    {t('Cancel', 'キャンセル')}
                  </button>
                </div>
              </>
            )}
          </>
        )}
      </details>

      {vers.length > 0 && (
        <section className="spec-admin-versions">
          <h2>{t('Versions', '版の履歴')}</h2>
          <p className="small muted">{t('Rolling back makes an earlier version current again, as a new version. Updated by is recorded for it too.', '元に戻すと、前の版が新しい版として現在の版になります。そのときも更新者が記録されます。')}</p>
          <table className="spec-table">
            <thead>
              <tr>
                <th scope="col">{t('Version', '版')}</th>
                <th scope="col">{t('Date', '日時')}</th>
                <th scope="col">{t('Updated by', '更新者')}</th>
                <th scope="col">{t('Note', '内容')}</th>
                <th scope="col">{t('Values', '項目数')}</th>
                <th scope="col" />
              </tr>
            </thead>
            <tbody>
              {vers.map((x, i) => (
                <tr key={x.v}>
                  <td>v{x.v}</td>
                  <td>{new Date(x.at).toLocaleString(isJa() ? 'ja-JP' : 'en-US')}</td>
                  <td>{x.by || '—'}</td>
                  <td>{x.note}</td>
                  <td>{x.rows.toLocaleString()}</td>
                  <td>
                    {i === 0 ? (
                      <span className="muted small">{t('current', '現在')}</span>
                    ) : (
                      <button
                        className="btn btn-sm btn-secondary"
                        disabled={busy}
                        onClick={async () => {
                          const by = name.trim() || (window.prompt(t('Updated by (your name)', '更新者（氏名）'), '') ?? '').trim();
                          if (!by) return;
                          if (!window.confirm(t(`Make version ${x.v} current again?`, `版 ${x.v} を現在の版に戻しますか？`))) return;
                          setName(by);
                          if (await rollback(x.v, by)) {
                            rememberName(by);
                            specsChanged();
                            setDone(null);
                            void refresh();
                          } else setErr(t('Rollback failed.', '元に戻せませんでした。'));
                        }}
                      >
                        {t('Roll back to this', 'この版に戻す')}
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
    </div>
  );
}
