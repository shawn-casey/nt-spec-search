import { useCallback, useEffect, useMemo, useState } from 'react';
import SpecLogin from '../components/SpecLogin';
import { isJa, t } from '../i18n';
import { manualDiffs, type DiffSide, type ManualDiff } from '../lib/manualDiffs';
import { fetchSpecs, onSessionChange, session } from '../lib/specData';
import type { SpecData } from '../lib/specSheet';

/** One manual's value(s) for a difference, with the manual number and page under it. */
function Side({ s, lang }: { s: DiffSide | null; lang: 'en' | 'ja' }) {
  if (!s) return <span className="muted">—</span>;
  return (
    <>
      <ul className="diff-values" lang={lang}>
        {s.values.map((v, i) => (
          <li key={i}>
            {v.label && <span className="diff-label">{v.label}: </span>}
            <strong>{v.text}</strong>
            {v.remark && <span className="diff-remark"> {/^\(.*\)$/.test(v.remark) ? v.remark : `(${v.remark})`}</span>}
          </li>
        ))}
      </ul>
      <p className="diff-src">{s.source}</p>
    </>
  );
}

const upperFirst = (s: string) => s.replace(/^[a-z]/, (c) => c.toUpperCase());

function Row({ d, n }: { d: ManualDiff; n: number }) {
  // A Japanese item that only says "same as above" (同上…) means nothing alone: name it from the English manual.
  const ja = d.ja && !/^同上/.test(d.ja.item) ? d.ja : null;
  const here = isJa() ? (ja ?? d.en ?? d.ja) : (d.en ?? d.ja);
  const note = isJa() ? d.note.ja || d.note.en : upperFirst(d.note.en || d.note.ja);
  return (
    <tr>
      <td className="diff-n">{n}</td>
      <td className="diff-machine">{d.machine}</td>
      <td className="diff-item">
        <span className="diff-item-name">{here?.item}</span>
        {here?.where && <span className="diff-where">{here.where}</span>}
        {note && <span className="diff-note">{note}</span>}
      </td>
      <td className="diff-side" data-label={t('English manual', '英語版の取説')}>
        <Side s={d.en} lang="en" />
      </td>
      <td className="diff-side" data-label={t('Japanese manual', '日本語版の取説')}>
        <Side s={d.ja} lang="ja" />
      </td>
    </tr>
  );
}

export default function ManualDiffs() {
  const [role, setRole] = useState<'sales' | 'editor' | null | undefined>(undefined);
  const [noApi, setNoApi] = useState(false);
  const [data, setData] = useState<SpecData | null>(null);
  const [err, setErr] = useState('');

  const refresh = useCallback(async () => {
    const s = await session();
    if (!s) {
      // Local preview (npm run dev) only: show the git-ignored local copy. The site always has its API.
      const local = import.meta.env.DEV ? await fetchSpecs() : null;
      if (local?.state === 'ok') {
        setRole('editor');
        setData(local.data);
        return;
      }
      setNoApi(true);
      setRole(null);
      return;
    }
    setRole(s.role);
    if (s.role !== 'editor') return;
    const load = await fetchSpecs();
    if (load.state === 'ok') setData(load.data);
    else if (load.state === 'empty') setData({ cols: [], rows: [] });
    else setErr(load.state === 'error' ? load.detail : load.state);
  }, []);

  useEffect(() => {
    Promise.resolve().then(() => refresh());
    return onSessionChange(() => void refresh());
  }, [refresh]);

  const diffs = useMemo(() => (data ? manualDiffs(data) : []), [data]);
  const machines = new Set(diffs.map((d) => d.machine)).size;

  const head = (
    <div className="page-head">
      <h1>{t('Manual differences', '取扱説明書の相違点')}</h1>
      <p className="lead">
        {t(
          'Specs where the English and Japanese manuals give different values. Spec Search shows a warning on these instead of an answer. Once the correct value is confirmed, correct the manual and update the spec table.',
          '同じ仕様について、英語版と日本語版の取扱説明書で値が異なる箇所です。仕様検索ではこれらに回答せず注意を表示しています。正しい値が確認できたら、取扱説明書を修正し、仕様表を更新してください。',
        )}
      </p>
    </div>
  );

  if (role === undefined)
    return (
      <div className="wrap page">
        {head}
        <p className="muted">{t('Loading…', '読み込み中…')}</p>
      </div>
    );

  if (noApi)
    return (
      <div className="wrap page">
        {head}
        <p className="note">{t('This page only works on the Spec Search site itself.', 'このページは仕様検索のサイト上でのみ使えます。')}</p>
      </div>
    );

  if (role !== 'editor')
    return (
      <div className="wrap page gate">
        <SpecLogin editor onDone={() => void refresh()} />
      </div>
    );

  return (
    <div className="wrap page manual-diffs">
      {head}
      {err && <p className="note spec-warn">{t(`Could not load the spec table (${err}).`, `仕様表を読み込めませんでした（${err}）。`)}</p>}
      {!data && !err && <p className="muted">{t('Loading…', '読み込み中…')}</p>}
      {data && diffs.length === 0 && <p className="callout">{t('No differences between the English and Japanese manuals are flagged in the spec table.', '仕様表には英語版と日本語版の相違点は登録されていません。')}</p>}
      {diffs.length > 0 && (
        <>
          <div className="diff-bar">
            <p className="diff-count">
              {t(`${diffs.length} differences · ${machines} machines`, `相違点 ${diffs.length}件・${machines}機種`)}
            </p>
            <button type="button" className="btn btn-secondary btn-sm no-print" onClick={() => window.print()}>
              {t('Print', '印刷')}
            </button>
          </div>
          <div className="diff-scroll">
            <table className="data-table diff-table">
              <thead>
                <tr>
                  <th className="diff-n">#</th>
                  <th>{t('Machine', '機種')}</th>
                  <th>{t('Spec', '仕様項目')}</th>
                  <th>{t('English manual', '英語版の取説')}</th>
                  <th>{t('Japanese manual', '日本語版の取説')}</th>
                </tr>
              </thead>
              <tbody>
                {diffs.map((d, i) => (
                  <Row key={d.key} d={d} n={i + 1} />
                ))}
              </tbody>
            </table>
          </div>
          <p className="small muted diff-foot">
            {t(
              'Values are copied exactly as each manual prints them. The number under each value is the manual and page.',
              '値は各取扱説明書の記載どおりです。値の下の番号は取扱説明書の番号とページです。',
            )}
          </p>
        </>
      )}
    </div>
  );
}
