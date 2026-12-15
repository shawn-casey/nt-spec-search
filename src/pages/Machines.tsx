import { useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { MODELS } from '../data/models';
import { learningCenterPage } from '../data/specSite';
import { t } from '../i18n';
import { downloadMachineRows } from '../lib/excelFiles';
import { fetchSpecs } from '../lib/specData';
import { docKind } from '../lib/specSearch';
import { MachineTable, WithEngine, type Engine } from './SpecSearch';

type Lang = 'en' | 'ja';

const docName = (doc: string) => {
  const k = docKind(doc);
  return k === 'catalog' ? t('Catalog', 'カタログ') : k === 'ja' ? t('Japanese manual', '日本語版取説') : t('English manual', '英語版取説');
};
const langName = (l: string) => (l === 'ja' ? t('Japanese', '日本語') : t('English', '英語'));
const machinePath = (name: string) => `/machines/${encodeURIComponent(name)}`;

function MachineList({ e }: { e: Engine }) {
  const info = useMemo(() => {
    const by = new Map<string, { docs: string[]; langs: string[]; rows: number }>();
    for (const r of e.data.rows) {
      const m = by.get(r.model) ?? { docs: [], langs: [], rows: 0 };
      if (!m.docs.includes(r.doc)) m.docs.push(r.doc);
      if (!m.langs.includes(r.lang)) m.langs.push(r.lang);
      m.rows++;
      by.set(r.model, m);
    }
    return by;
  }, [e]);
  const mapped = new Set(Object.values(e.data.site));
  const noTable = MODELS.filter((m) => !mapped.has(m.id)).map((m) => m.name.replace(/³/g, '3'));

  return (
    <>
      <p className="lead">
        {t(
          `${e.index.models.length} machines have a manual spec table here. Open one to see all its specs.`,
          `${e.index.models.length} 機種の取説の仕様表を収録しています。機種を開くと全仕様を表示します。`,
        )}
      </p>
      <ul className="machine-list">
        {e.index.models.map((name) => {
          const m = info.get(name);
          const langs = ['ja', 'en'].filter((l) => m?.langs.includes(l));
          return (
            <li key={name}>
              <Link className="card machine-card" to={machinePath(name)}>
                <span className="machine-name">{name}</span>
                <span className="machine-langs">{langs.map(langName).join(t(' · ', '・'))}</span>
                <span className="machine-docs">
                  {m?.docs.map((d) => (
                    <span key={d}>
                      {docName(d)} <span className="machine-doc">{d}</span>
                    </span>
                  ))}
                </span>
                <span className="machine-rows">{t(`${m?.rows ?? 0} values`, `${m?.rows ?? 0} 項目`)}</span>
              </Link>
            </li>
          );
        })}
      </ul>
      {noTable.length > 0 && (
        <p className="small muted machine-missing">
          {t(`No manual spec table here yet: ${noTable.join(', ')}.`, `取説の仕様表が未収録の機種：${noTable.join('、')}。`)}
        </p>
      )}
    </>
  );
}

export default function Machines() {
  return (
    <div className="wrap page">
      <div className="page-head">
        <h1>{t('Machines', '機種一覧')}</h1>
      </div>
      <WithEngine>{(e) => <MachineList e={e} />}</WithEngine>
    </div>
  );
}

/** This machine's rows as a change sheet (exact naming and IDs), for a change sheet or the AI prompt. */
function MachineRowsButton({ name }: { name: string }) {
  const [busy, setBusy] = useState(false);
  if (import.meta.env.VITE_SPECS_EMBED === '1') return null; // the offline copy may not have the site's current IDs
  return (
    <button
      type="button"
      className="btn btn-sm btn-secondary"
      disabled={busy}
      title={t('An Excel file in change-sheet form, with the IDs and exact names of this machine’s rows', 'この機種の行（IDと正確な表記）を変更シートの形式でExcelに書き出します')}
      onClick={async () => {
        setBusy(true);
        const load = await fetchSpecs();
        if (load.state === 'ok') await downloadMachineRows(load.data, name).catch(() => {});
        setBusy(false);
      }}
    >
      {t("Download this machine's rows", 'この機種の行をダウンロード')}
    </button>
  );
}

export function MachinePage() {
  const { name = '' } = useParams();
  const lang = t<Lang>('en', 'ja');
  return (
    <div className="wrap page machine-page">
      <p className="crumbs">
        <Link to="/machines">{t('← All machines', '← 機種一覧')}</Link>
      </p>
      <WithEngine>
        {(e) =>
          e.index.models.includes(name) ? (
            <>
              <div className="machine-head">
                <h1>{name}</h1>
                {e.siteIdOf(name) && (
                  <a className="text-link small" href={learningCenterPage(e.siteIdOf(name)!)} target="_blank" rel="noreferrer">
                    {t('Learning Center page', 'ラーニングセンターの機種ページ')}
                  </a>
                )}
                <MachineRowsButton name={name} />
              </div>
              <MachineTable key={name} e={e} model={name} lang={lang} />
            </>
          ) : (
            <p className="note">{t(`There is no manual spec table for “${name}” here.`, `「${name}」の取説の仕様表は収録されていません。`)}</p>
          )
        }
      </WithEngine>
    </div>
  );
}
