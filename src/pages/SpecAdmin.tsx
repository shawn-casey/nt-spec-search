import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import SpecLogin from '../components/SpecLogin';
import { SPEC_SITE } from '../data/specSite';
import { isJa, t } from '../i18n';
import { fetchSpecs, logout, publish, rollback, session, specsChanged, versions, type VersionInfo } from '../lib/specData';
import { compile, diff, ensureIds, parseSheet, sheetRows, SHEET_COLS, STATUS_CODES, toRecords, type Diff, type Rec, type SheetProblem, type SpecData } from '../lib/specSheet';

type Stage =
  | { kind: 'idle' }
  | { kind: 'reading'; name: string }
  | { kind: 'problems'; name: string; problems: SheetProblem[] }
  | { kind: 'preview'; name: string; next: SpecData; d: Diff; first: boolean }
  | { kind: 'publishing' }
  | { kind: 'done'; v: VersionInfo };

const EMPTY: SpecData = { cols: [], rows: [] };

const HOW_TO = (): string[][] => [
  [t('How to update the spec table', '仕様表の更新方法')],
  [''],
  [t('1. Edit the "Specs" sheet. One row is one value from a manual or catalog table.', '1.「Specs」シートを編集します。1行が取説・カタログの表の1つの値です。')],
  [t('2. To change a value, edit Value (and Unit or Remarks if needed). Keep the ID.', '2. 値を変えるときは「値」（必要なら「単位」「備考」）を書き換えます。IDはそのままにしてください。')],
  [t('3. To add a value, add a row and leave ID empty. Machine, Language (en or ja), Item, Value, Document and Page are required.', '3. 値を追加するときは行を追加し、IDは空欄にします。機種・言語（en/ja）・項目・値・資料番号・ページは必須です。')],
  [t('4. To remove a value, delete its row.', '4. 値を削除するときは、その行を削除します。')],
  [t('5. If the same value is in the other-language manual, change that row too. Pair ID shows which row it is.', '5. 他言語の取説にも同じ値がある場合は、その行も変更してください。対応行IDがその行のIDです。')],
  [t('6. Save as .xlsx and upload it on the Update data page. You will see every change before anything is published.', '6. .xlsx で保存し、「データ更新」ページでアップロードします。公開前にすべての変更を確認できます。')],
  [''],
  [t('Rows you change are marked "ed" (edited by staff, not re-checked against a manual) with the date.', '変更した行は「ed」（社内で編集、取説とは未照合）と日付が付きます。')],
  [t('"Other manual" is filled in automatically from Pair ID; you do not need to edit it.', '「他言語の取説」は対応行IDから自動で入ります。編集は不要です。')],
  [t('Every publish is kept as a version and can be rolled back on the Update data page.', '公開のたびに版が保存され、「データ更新」ページで元に戻せます。')],
  [''],
  [t('Check status codes', '確認状態のコード')],
  ...Object.entries(STATUS_CODES).map(([k, v]) => [`${k}: ${isJa() ? v.ja : v.en}`]),
];

async function downloadWorkbook(data: SpecData) {
  const { default: writeXlsxFile } = await import('write-excel-file/browser');
  const lang = isJa() ? 'ja' : 'en';
  const rows = sheetRows(data, lang);
  const header = rows[0].map((h) => ({ value: h, fontWeight: 'bold' as const, backgroundColor: '#E8F1EC', wrap: true }));
  const v = data.version ? ` v${data.version}` : '';
  await writeXlsxFile(
    [
      {
        sheet: 'Specs',
        data: [header, ...rows.slice(1)],
        columns: SHEET_COLS.map((c) => ({ width: c.w })),
        stickyRowsCount: 1,
      },
      { sheet: isJa() ? '更新方法' : 'How to edit', data: HOW_TO(), columns: [{ width: 120 }] },
    ],
    {},
  ).toFile(`Nakamura-Tome spec table${v}.xlsx`);
}

function DiffList({ d }: { d: Diff }) {
  const MAX = 150;
  const label = (r: Rec) => `${r.m}${r.e ? ` (${r.e})` : ''} · ${r.l === 'ja' ? 'JA' : 'EN'} · ${r.i}${r.o ? ` · ${r.o}` : ''}`;
  return (
    <div className="spec-diff">
      {d.changed.length > 0 && (
        <section>
          <h3>{t(`Changed (${d.changed.length})`, `変更（${d.changed.length}件）`)}</h3>
          <ul>
            {d.changed.slice(0, MAX).map(({ before, after, fields }) => (
              <li key={after.id}>
                <span className="muted small">{after.id}</span> {label(after)}
                {fields.map((f) => (
                  <div key={f} className="spec-diff-line">
                    <span className="muted small">{SHEET_COLS.find((c) => c.key === f)?.[isJa() ? 'ja' : 'en'] ?? f}</span>{' '}
                    <del>{before[f] || '—'}</del> → <ins>{after[f] || '—'}</ins>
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
                {label(r)}: <ins>{r.v}</ins> {r.u} <span className="muted small">{r.d} p.{r.p}</span>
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
                <span className="muted small">{r.id}</span> {label(r)}: <del>{r.v}</del> {r.u}
              </li>
            ))}
          </ul>
        </section>
      )}
      {(d.changed.length > MAX || d.added.length > MAX || d.removed.length > MAX) && (
        <p className="small muted">{t(`Only the first ${MAX} of each list are shown.`, `各リストは最初の${MAX}件のみ表示しています。`)}</p>
      )}
    </div>
  );
}

export default function SpecAdmin() {
  const [role, setRole] = useState<'sales' | 'editor' | null | undefined>(undefined);
  const [noApi, setNoApi] = useState(false);
  const [current, setCurrent] = useState<SpecData | null>(null);
  const [vers, setVers] = useState<VersionInfo[]>([]);
  const [stage, setStage] = useState<Stage>({ kind: 'idle' });
  const [note, setNote] = useState('');
  const [err, setErr] = useState('');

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
  }, [refresh]);

  const onFile = async (file: File) => {
    if (!current) return;
    setErr('');
    setStage({ kind: 'reading', name: file.name });
    try {
      const { readSheet } = await import('read-excel-file/browser');
      let table: unknown[][];
      try {
        table = (await readSheet(file, 'Specs')) as unknown[][];
      } catch {
        table = (await readSheet(file)) as unknown[][];
      }
      const { recs, problems } = parseSheet(table);
      if (problems.length) {
        setStage({ kind: 'problems', name: file.name, problems });
        return;
      }
      const first = current.rows.length === 0;
      const base: SpecData = first ? { cols: SHEET_COLS.map((c) => c.key), rows: recs.map((r) => SHEET_COLS.map((c) => r[c.key] ?? '')) } : current;
      const next = { ...compile(base, recs), site: { ...SPEC_SITE, ...(current.site ?? {}) }, built: current.built ?? new Date().toISOString().slice(0, 10) };
      const d = diff(first ? [] : ensureIds(toRecords(current)), toRecords(next));
      setStage({ kind: 'preview', name: file.name, next, d, first });
    } catch (e) {
      setStage({ kind: 'idle' });
      setErr(t(`Could not read that file: ${String(e)}`, `ファイルを読み込めませんでした：${String(e)}`));
    }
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

  const curV = vers[0]?.v ?? 0;
  const pending = stage.kind === 'preview' ? stage : null;
  const nothing = pending && !pending.first && !pending.d.added.length && !pending.d.removed.length && !pending.d.changed.length;

  return (
    <div className="wrap spec-admin">
      <div className="page-head">
        <h1>{t('Update spec data', '仕様データの更新')}</h1>
        <p className="lead">
          {t(
            'Download the spec table as Excel, edit it, and upload it here. You see every change before it goes live, and every version can be rolled back.',
            '仕様表をExcelでダウンロードして編集し、ここでアップロードします。公開前にすべての変更を確認でき、どの版にも戻せます。',
          )}
        </p>
      </div>

      {err && <p className="note spec-warn">{err}</p>}

      <section className="card card-pad spec-admin-step">
        <h2>{t('1. Current data', '1. 現在のデータ')}</h2>
        {current && current.rows.length > 0 ? (
          <p>
            {t('Version', '版')} {curV || '—'} · {current.rows.length.toLocaleString()} {t('values', '項目')} · {new Set(toRecords(current).map((r) => r.m)).size} {t('machines', '機種')}
            {vers[0] && (
              <span className="muted">
                {' '}
                · {new Date(vers[0].at).toLocaleString(isJa() ? 'ja-JP' : 'en-US')} · {vers[0].note}
              </span>
            )}
          </p>
        ) : (
          <p className="muted">{t('No data yet. Upload the master Excel file to start.', 'まだデータがありません。マスターのExcelファイルをアップロードしてください。')}</p>
        )}
        {current && current.rows.length > 0 && (
          <button className="btn btn-secondary" onClick={() => void downloadWorkbook({ ...current, version: curV })}>
            {t('Download as Excel', 'Excelでダウンロード')}
          </button>
        )}
      </section>

      <section className="card card-pad spec-admin-step">
        <h2>{t('2. Upload the edited file', '2. 編集したファイルをアップロード')}</h2>
        <input
          type="file"
          accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
          disabled={!current || stage.kind === 'reading' || stage.kind === 'publishing'}
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = '';
            if (f) void onFile(f);
          }}
        />
        {stage.kind === 'reading' && <p className="muted">{t(`Reading ${stage.name}…`, `${stage.name} を読み込み中…`)}</p>}
        {stage.kind === 'problems' && (
          <div className="spec-warn">
            <strong>{t(`${stage.name} has ${stage.problems.length} problem(s). Nothing was changed.`, `${stage.name} に問題が${stage.problems.length}件あります。何も変更していません。`)}</strong>
            <ul>
              {stage.problems.slice(0, 50).map((p, i) => (
                <li key={i}>
                  {t('Row', '行')} {p.row}: {p.message}
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>

      {pending && (
        <section className="card card-pad spec-admin-step">
          <h2>{t('3. Check the changes and publish', '3. 変更を確認して公開')}</h2>
          {pending.first ? (
            <p>
              {t(`First load: ${pending.next.rows.length.toLocaleString()} values.`, `初回登録：${pending.next.rows.length.toLocaleString()}項目。`)}
            </p>
          ) : nothing ? (
            <p className="muted">{t('No changes compared with the current data.', '現在のデータから変更はありません。')}</p>
          ) : (
            <DiffList d={pending.d} />
          )}
          {!nothing && (
            <>
              <label className="spec-admin-note">
                <span>{t('What changed, and why (kept with this version)', '変更内容と理由（この版に記録されます）')}</span>
                <input className="search" value={note} onChange={(e) => setNote(e.target.value)} placeholder={t('e.g. WT-100 weight corrected from the 2027 catalog', '例：WT-100の質量を2027年版カタログで修正')} />
              </label>
              <div className="btn-row">
                <button
                  className="btn btn-primary"
                  disabled={!note.trim()}
                  onClick={async () => {
                    setStage({ kind: 'publishing' });
                    const r = await publish(curV, note.trim(), pending.next);
                    if (r.ok) {
                      setNote('');
                      specsChanged();
                      setStage({ kind: 'done', v: r.version });
                      void refresh();
                    } else {
                      setStage(pending);
                      setErr(
                        r.error.startsWith('stale')
                          ? t('Someone else published while you were working. Download the latest data and redo your change.', '作業中に他の人が公開しました。最新のデータをダウンロードしてやり直してください。')
                          : t(`Publishing failed: ${r.error}`, `公開に失敗しました：${r.error}`),
                      );
                    }
                  }}
                >
                  {t('Publish', '公開する')}
                </button>
                <button className="btn btn-secondary" onClick={() => setStage({ kind: 'idle' })}>
                  {t('Cancel', 'キャンセル')}
                </button>
              </div>
            </>
          )}
        </section>
      )}
      {stage.kind === 'publishing' && <p className="muted">{t('Publishing…', '公開中…')}</p>}
      {stage.kind === 'done' && (
        <p className="note">
          {t(`Published as version ${stage.v.v}. Spec search shows it now.`, `版 ${stage.v.v} として公開しました。仕様検索にすぐ反映されます。`)}{' '}
          <Link to="/">{t('Open Spec search', '仕様検索を開く')}</Link>
        </p>
      )}

      {vers.length > 0 && (
        <section className="spec-admin-versions">
          <h2>{t('Versions', '版の履歴')}</h2>
          <table className="spec-table">
            <tbody>
              {vers.map((x, i) => (
                <tr key={x.v}>
                  <td>v{x.v}</td>
                  <td>{new Date(x.at).toLocaleString(isJa() ? 'ja-JP' : 'en-US')}</td>
                  <td>{x.note}</td>
                  <td>
                    {x.rows.toLocaleString()} {t('values', '項目')}
                  </td>
                  <td>
                    {i === 0 ? (
                      <span className="muted small">{t('current', '現在')}</span>
                    ) : (
                      <button
                        className="btn btn-sm btn-secondary"
                        onClick={async () => {
                          if (!window.confirm(t(`Make version ${x.v} current again?`, `版 ${x.v} を現在の版に戻しますか？`))) return;
                          if (await rollback(x.v)) {
                            specsChanged();
                            void refresh();
                          }
                          else setErr(t('Rollback failed.', '元に戻せませんでした。'));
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

      <p className="small muted">
        <button
          className="btn btn-sm btn-secondary"
          onClick={async () => {
            await logout();
            void refresh();
          }}
        >
          {t('Log out', 'ログアウト')}
        </button>
      </p>
    </div>
  );
}
