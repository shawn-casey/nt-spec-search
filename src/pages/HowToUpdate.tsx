import { useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { t } from '../i18n';
import { AI_PROMPT } from '../lib/aiPrompt';
import { downloadTemplate } from '../lib/excelFiles';
import { FOLDERS } from '../lib/sharedFolder';

function CopyText({ text, label }: { text: string; label: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      className="btn btn-sm btn-primary"
      onClick={async () => {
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
        setCopied(true);
        window.setTimeout(() => setCopied(false), 2000);
      }}
    >
      {copied ? t('Copied', 'コピーしました') : label}
    </button>
  );
}

function Job({ letter, title, children }: { letter: string; title: string; children: ReactNode }) {
  return (
    <section className="howto-job">
      <h3>
        <span className="job-letter" aria-hidden="true">
          {letter}
        </span>
        <span>{title}</span>
      </h3>
      <ol className="num-list">{children}</ol>
    </section>
  );
}

/** On wide screens: the guide's sections, beside it. Buttons, since the address's # holds the page route. */
function Toc() {
  const items: [string, string][] = [
    ['howto-folders', t('The shared folder', '共有フォルダ')],
    ['howto-jobs', t('Three typical jobs', 'よくある3つの作業')],
    ['howto-publishing', t('Publishing, step by step', '公開のしかた')],
    ['howto-marks', t('What the check marks mean', 'チェックマークの意味')],
    ['howto-rollback', t('Rolling back', '元に戻す')],
    ['howto-prompt', t('The AI prompt', 'AI用プロンプト')],
  ];
  const go = (id: string) => {
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    document.getElementById(id)?.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' });
  };
  return (
    <nav className="howto-toc" aria-label={t('On this page', 'このページの内容')}>
      <p className="howto-toc-title">{t('On this page', 'このページの内容')}</p>
      <ul>
        {items.map(([id, label]) => (
          <li key={id}>
            <button type="button" onClick={() => go(id)}>
              {label}
            </button>
          </li>
        ))}
      </ul>
    </nav>
  );
}

export default function HowToUpdate() {
  const [promptLang, setPromptLang] = useState<'ja' | 'en'>(t('en', 'ja'));
  return (
    <div className="wrap page howto-layout">
      <div className="howto">
        <div className="page-head">
          <h1>{t('How to update the spec data', '仕様データの更新手順')}</h1>
          <p className="lead">
            {t(
              'Every change to the spec table goes through a change sheet: a small Excel file with one row per change. You upload it on the Update data page, check what it will change, and publish.',
              '仕様表の変更は、すべて「変更シート」（1行に1つの変更を書く小さなExcel）で行います。「データ更新」ページでアップロードし、変更内容を確認してから公開します。',
            )}
          </p>
        </div>

        <p className="callout callout-danger howto-rule">
          <strong>{t('Never edit the master Excel by hand.', 'マスターのExcelは直接編集しないでください。')}</strong>{' '}
          {t('It has 13,000+ rows and is easy to break. Spec Search makes a new master for you after every publish.', '13,000行以上あり、壊れやすいためです。公開するたびに Spec Search が新しいマスターを作ります。')}
        </p>

        <section className="howto-sec" id="howto-folders">
          <h2>{t('The shared folder', '共有フォルダ')}</h2>
          <table className="data-table howto-folders">
            <tbody>
              {FOLDERS.map((f) => (
                <tr key={f.name}>
                  <th scope="row">{f.name}</th>
                  <td>{t(f.en, f.ja)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="btn-row howto-after">
            <button type="button" className="btn btn-sm btn-secondary" onClick={() => void downloadTemplate()}>
              {t('Download the change-sheet template', '変更シートのテンプレートをダウンロード')}
            </button>
          </p>
        </section>

        <section className="howto-sec" id="howto-jobs">
          <h2>{t('Three typical jobs', 'よくある3つの作業')}</h2>
          <div className="howto-jobs">
            <Job letter="a" title={t('Fix one wrong value', '間違った値を1つ直す')}>
              <li>{t('Open Machines > the machine, and press "Download this machine\'s rows".', '「機種一覧」で機種を開き、「この機種の行をダウンロード」を押します。')}</li>
              <li>{t('Copy the row with the wrong value into a copy of the change-sheet template.', 'その値の行を、変更シートのテンプレート（のコピー）に貼り付けます。')}</li>
              <li>{t('Write Change in Action and the right value in Value. Keep the ID.', '「操作」に「変更」、「値」に正しい値を書きます。IDはそのままにします。')}</li>
              <li>{t('Fill Reason / source (where the right value comes from) and Requested by.', '「理由・出典」（正しい値の出典）と「依頼者」を書きます。')}</li>
              <li>{t('Publish it (see "Publishing" below). Attach the manual PDF if you have it.', '下の「公開のしかた」のとおり公開します。取説のPDFがあれば添付します。')}</li>
            </Job>
            <Job letter="b" title={t('Add a new machine from its manual', '新しい機種を取説から追加する')}>
              <li>{t('Put the manual PDF in 02_Inbox. Find its spec-table pages and save them as one PDF.', '取説のPDFを 02_Inbox に入れます。仕様表のページを1つのPDFに保存します。')}</li>
              <li>
                {t(
                  'With Genspark (or another AI assistant): give it the spec pages, the change-sheet template and the prompt below. Optionally add another machine\'s rows as an example of the naming. It returns a filled Changes sheet with one Add row per value.',
                  'Genspark（または他のAIアシスタント）を使う場合：仕様表のページ、変更シートのテンプレート、下のプロンプトを渡します。表記の例として他の機種の行を添えてもかまいません。値ごとに「追加」の行が入った Changes シートが返ってきます。',
                )}
              </li>
              <li>{t('Without AI: type one Add row per value into the template.', 'AIを使わない場合：テンプレートに値ごとに「追加」の行を入力します。')}</li>
              <li>{t('Rows the AI marked CHECK in Remarks: look at the page, fix the row and delete CHECK. Spec Search will not take the sheet while CHECK is there.', 'AIが備考に CHECK と書いた行は、ページを見て直し、CHECK を消します。CHECK が残っているとアップロードできません。')}</li>
              <li>{t('Publish it with the PDF attached. Look closely at every ⚠ row.', 'PDFを添付して公開します。⚠ の行は必ずページで確認します。')}</li>
            </Job>
            <Job letter="c" title={t('Act on feedback from sales', '営業からの指摘に対応する')}>
              <li>{t('Keep the message in 02_Inbox.', '指摘の内容を 02_Inbox に保存します。')}</li>
              <li>{t('Check the manual page first. The manual is the source; do not change a value only because someone remembers it differently.', 'まず取説のページを確認します。基準は取説です。記憶違いだけで値を変えないでください。')}</li>
              <li>{t('If the table is wrong, do job (a), with the person who reported it in Requested by. If the manual itself is wrong, tell engineering instead.', '表が間違っていれば (a) の手順で直し、「依頼者」に指摘した人を書きます。取説そのものが間違っている場合は技術部門に連絡します。')}</li>
            </Job>
          </div>
        </section>

        <section className="howto-sec" id="howto-publishing">
          <h2>{t('Publishing, step by step', '公開のしかた')}</h2>
          <ol className="num-list howto-steps">
            <li>
              {t('Open ', '')}
              <Link to="/update">{t('Update data', 'データ更新')}</Link>
              {t(' and enter the editor password.', ' を開き、編集用パスワードを入力します。')}
            </li>
            <li>{t('Under "Apply a change sheet", choose your change sheet, and the manual PDF(s) if you have them.', '「変更シートを適用」で変更シートを選び、取説のPDFがあれば選びます。')}</li>
            <li>{t('If problems are listed (with Excel row numbers), fix them in the file and choose it again. Nothing changes until the sheet has no problems.', '問題が表示されたら（Excelの行番号付き）、ファイルを直して選び直します。問題がなくなるまで何も変わりません。')}</li>
            <li>{t('Check the preview: every change, by machine, before → after, with the PDF check.', 'プレビューを確認します。機種ごとに、すべての変更が「変更前 → 変更後」とPDF照合の結果付きで表示されます。')}</li>
            <li>{t('Write what changed and why, and your name in Updated by. Press Publish.', '変更内容と理由、「更新者」に氏名を書いて「公開する」を押します。')}</li>
            <li>{t('The new master "Spec table YYYY-MM-DD vN.xlsx" downloads by itself. Put it in 01_Active, move the old master to 04_Backup, and the change sheet to 03_Change sheets.', '新しいマスター「Spec table YYYY-MM-DD vN.xlsx」が自動でダウンロードされます。01_Active に入れ、古いマスターは 04_Backup に、変更シートは 03_Change sheets に移します。')}</li>
          </ol>
        </section>

        <section className="howto-sec" id="howto-marks">
          <h2>{t('What the check marks mean', 'チェックマークの意味')}</h2>
          <table className="data-table howto-marks">
            <tbody>
              <tr>
                <th scope="row">
                  <span className="spec-mark is-ok">✓</span>
                </th>
                <td>{t('Every figure of the value, and the item name, are printed on the cited page of the PDF. A new row checked this way is saved as "read twice" (2x) instead of "edited".', '値のすべての数字と項目名が、PDFの該当ページに印刷されていました。この照合を通った新しい行は「編集」ではなく「2通りで読み取り」（2x）として登録されます。')}</td>
              </tr>
              <tr>
                <th scope="row">
                  <span className="spec-mark is-warn">⚠</span>
                </th>
                <td>{t('Not found on that page: a wrong figure, a wrong page number, or a page the PDF does not have. Look at the page. To publish ⚠ rows you must tick "publish anyway".', 'そのページで見つかりませんでした。数字の誤り、ページ番号の誤り、PDFにないページなどです。ページを確認してください。⚠ の行を公開するには「それでも公開する」にチェックが必要です。')}</td>
              </tr>
              <tr>
                <th scope="row">
                  <span className="spec-mark is-none">–</span>
                </th>
                <td>{t('No PDF was attached for that document, so nothing was checked.', 'その資料のPDFが添付されていないため、照合していません。')}</td>
              </tr>
            </tbody>
          </table>
          <p className="small muted howto-after">
            {t('✓ means the figures are on the page, not that they are in the right cell. Wrong figures are caught about 9 times in 10; always read the preview.', '✓ は数字がページにあることを示すもので、正しいセルの値であることまでは保証しません。数字の誤りは約9割を検出できます。プレビューは必ず目で確認してください。')}
          </p>
        </section>

        <section className="howto-sec" id="howto-rollback">
          <h2>{t('Rolling back', '元に戻す')}</h2>
          <p className="howto-text">
            {t('On Update data, under Versions, press "Roll back to this" next to the version you want back. It becomes the current version again (as a new version, with your name). Then download the master again for 01_Active.', '「データ更新」の「版の履歴」で、戻したい版の「この版に戻す」を押します。その版が（新しい版として、更新者の名前付きで）現在の版になります。そのあと 01_Active 用にマスターをダウンロードし直します。')}
          </p>
        </section>

        <section className="howto-sec" id="howto-prompt">
          <h2 id="ai-prompt">{t('The AI prompt', 'AI用プロンプト')}</h2>
          <p className="howto-text">
            {t(
              'For Genspark or any AI assistant. Attach the manual\'s spec pages (PDF) and the change-sheet template, then paste this. Check the result like any other change sheet: the PDF check on the Update data page will point at figures it got wrong.',
              'Genspark などのAIアシスタント用です。取説の仕様表のページ（PDF）と変更シートのテンプレートを添付し、これを貼り付けます。結果は他の変更シートと同じように確認します。「データ更新」ページのPDF照合が、誤った数字を指摘します。',
            )}
          </p>
          <div className="howto-prompt">
            <div className="prompt-bar">
              <div className="seg seg-sm" role="group" aria-label={t('Prompt language', 'プロンプトの言語')}>
                <button type="button" aria-pressed={promptLang === 'ja'} onClick={() => setPromptLang('ja')}>
                  日本語
                </button>
                <button type="button" aria-pressed={promptLang === 'en'} onClick={() => setPromptLang('en')}>
                  English
                </button>
              </div>
              <CopyText text={AI_PROMPT[promptLang]} label={promptLang === 'ja' ? t('Copy the Japanese prompt', '日本語のプロンプトをコピー') : t('Copy the English prompt', '英語のプロンプトをコピー')} />
            </div>
            <pre lang={promptLang}>{AI_PROMPT[promptLang]}</pre>
          </div>
        </section>
      </div>
      <Toc />
    </div>
  );
}
