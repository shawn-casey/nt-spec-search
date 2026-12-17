import { useState } from 'react';
import { Link } from 'react-router-dom';
import { t } from '../i18n';
import { CLAUDE_PROMPT } from '../lib/aiPrompt';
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

/** On wide screens: the guide's sections, beside it. Buttons, since the address's # holds the page route. */
function Toc() {
  const items: [string, string][] = [
    ['howto-claude', t('Update from a new manual', '新しい取説で更新')],
    ['howto-prompt', t('The Claude prompt', 'Claude 用プロンプト')],
    ['howto-preview', t('What Spec Search checks', 'Spec Search の確認内容')],
    ['howto-fix', t('A single fix', '1か所だけ直す')],
    ['howto-folders', t('The shared folder', '共有フォルダ')],
    ['howto-rollback', t('Rolling back', '元に戻す')],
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
  const update = <Link to="/update">{t('Update data', 'データ更新')}</Link>;
  return (
    <div className="wrap page howto-layout">
      <div className="howto">
        <div className="page-head">
          <h1>{t('How to update the spec data', '仕様データの更新手順')}</h1>
          <p className="lead">
            {t(
              'The usual way: give your company Claude the current master Excel and the new manual, upload the master it returns on the Update data page, check what changes, and publish. For a single fix, use a change sheet.',
              '通常の手順：社内の Claude に現在のマスターExcelと新しい取説を渡し、返ってきたマスターを「データ更新」ページでアップロードし、変更内容を確認して公開します。1か所だけ直すときは変更シートを使います。',
            )}
          </p>
        </div>

        <p className="callout callout-danger howto-rule">
          <strong>{t('Never edit the master Excel by hand.', 'マスターのExcelは手で編集しないでください。')}</strong>{' '}
          {t('It has 13,000+ rows and is easy to break. Claude edits it with the prompt below, or you use a change sheet; Spec Search shows and checks every change before it goes live.', '13,000行以上あり、壊れやすいためです。下のプロンプトで Claude に編集させるか、変更シートを使います。Spec Search は公開前にすべての変更を表示して確認します。')}
        </p>

        <section className="howto-sec" id="howto-claude">
          <h2>{t('Update from a new manual, with Claude', '新しい取説で更新する（Claude を使う）')}</h2>
          <ol className="num-list howto-steps">
            <li>
              {t('On ', '')}
              {update}
              {t(', press "Download the master Excel" (or take the current master from 01_Active). Keep its "How to edit" sheet: its second line says which version the file was made from.', ' で「マスターのExcelをダウンロード」を押します（または 01_Active の現在のマスターを使います）。「更新方法」シートは残します。2行目に、どの版から作ったファイルかが書かれています。')}
            </li>
            <li>{t('Give Claude the master and the new manual PDF(s) with the prompt below. Write any other changes you want in your message. Claude returns the complete master and lists every change at the end of the chat.', 'マスターと新しい取説のPDFを、下のプロンプトと一緒に Claude に渡します。ほかに変えたいことがあればメッセージに書きます。Claude は完全なマスターを返し、チャットの最後にすべての変更を一覧にします。')}</li>
            <li>{t('On Update data, under "Replace the whole table", choose the file Claude returned, and add the manual PDF(s).', '「データ更新」の「表全体を置き換える」で、Claude が返したファイルを選び、取説のPDFも添付します。')}</li>
            <li>{t('Read the preview: every changed, added and removed row, the ⚠ marks (look at those pages), and any red "would undo" warning. Compare it with Claude\'s list: nothing else should change.', 'プレビューを確認します：変更・追加・削除されたすべての行、⚠ のマーク（そのページを確認）、赤い「元に戻してしまう」警告。Claude の一覧と見比べ、それ以外に変わっている行がないことを確かめます。')}</li>
            <li>{t('Write what changed and why, and your name in Updated by. Press Publish.', '変更内容と理由、「更新者」に氏名を書いて「公開する」を押します。')}</li>
            <li>{t('Press "Download the new master", put it in 01_Active and move the old master to 04_Backup. Save Claude\'s list of changes in 03_Change sheets.', '「新しいマスターをダウンロード」を押して 01_Active に入れ、古いマスターは 04_Backup に移します。Claude の変更一覧は 03_Change sheets に保存します。')}</li>
          </ol>
        </section>

        <section className="howto-sec" id="howto-prompt">
          <h2 id="ai-prompt">{t('The Claude prompt', 'Claude 用プロンプト')}</h2>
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
              <CopyText text={CLAUDE_PROMPT[promptLang]} label={promptLang === 'ja' ? t('Copy the Japanese prompt', '日本語のプロンプトをコピー') : t('Copy the English prompt', '英語のプロンプトをコピー')} />
            </div>
            <pre lang={promptLang}>{CLAUDE_PROMPT[promptLang]}</pre>
          </div>
          <div className="callout howto-project">
            <p className="callout-title">{t('Claude Project setup (saves repeating this every time)', 'Claude のプロジェクトを作る（毎回の準備を省けます）')}</p>
            <ul>
              <li>{t('Create a project in Claude, for example "Spec table updates".', 'Claude でプロジェクトを作ります（例：「仕様表の更新」）。')}</li>
              <li>{t('Project instructions: paste the prompt above.', 'プロジェクトの指示：上のプロンプトを貼り付けます。')}</li>
              <li>{t('Project files: add the current master Excel.', 'プロジェクトのファイル：現在のマスターExcelを追加します。')}</li>
              <li>{t('Each update is then a new chat in the project: attach the new manual PDF and write "Here is the new manual" (and any other changes).', 'あとは更新のたびにプロジェクトで新しいチャットを開き、新しい取説のPDFを添付して「新しい取説です」と書くだけです（ほかの変更があれば書き添えます）。')}</li>
              <li>
                <strong>{t('After every publish, replace the master in the project with the new one.', '公開するたびに、プロジェクトのマスターを新しいものに入れ替えてください。')}</strong>{' '}
                {t('Otherwise Claude works from an old version, and Spec Search will warn that the upload would undo newer changes.', 'そうしないと Claude が古い版をもとに作業し、Spec Search が「新しい変更を元に戻してしまう」と警告します。')}
              </li>
            </ul>
          </div>
        </section>

        <section className="howto-sec" id="howto-preview">
          <h2>{t('What Spec Search checks', 'Spec Search の確認内容')}</h2>
          <ul className="howto-list">
            <li>{t('Spec Search sets the check status itself. A new or changed row is saved as edited by staff (ed), or as read twice (2x) when its value is found on the PDF page. A check status changed in the file is ignored and listed; only a conflict (cf) with a conflict note is taken.', '確認状態は Spec Search が設定します。新しい行・変更した行は「社内で編集」（ed）として、PDFのページで値を確認できた場合は「2通りで読み取り」（2x）として登録されます。ファイルで確認状態だけを変えても無視され、一覧に表示されます。相違メモ付きの相違（cf）だけは反映されます。')}</li>
            <li>{t('If the file was made from an older master, the rows whose newer changes it would undo are listed in red. To publish, you must tick "I want to undo those changes". Usually the right fix is to download the current master and ask Claude again.', 'ファイルが古いマスターから作られている場合、新しい変更を元に戻してしまう行が赤で表示されます。公開するには「これらの変更を元に戻します」へのチェックが必要です。多くの場合は、現在のマスターをダウンロードして Claude にもう一度頼むのが正しい対処です。')}</li>
            <li>{t('If the file does not say which version it was made from (for example because the "How to edit" sheet was dropped), an amber note asks you to check the changed rows carefully, and rows that recent versions also changed are listed.', 'どの版から作られたかが書かれていない場合（「更新方法」シートが消えた場合など）は、変更された行を注意して確認するよう黄色の注意が表示され、最近の版でも変更された行が一覧になります。')}</li>
          </ul>
          <table className="data-table howto-marks">
            <tbody>
              <tr>
                <th scope="row">
                  <span className="spec-mark is-ok">✓</span>
                </th>
                <td>{t('Every figure of the value, and the item name, are printed on the cited page of the PDF.', '値のすべての数字と項目名が、PDFの該当ページに印刷されていました。')}</td>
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

        <section className="howto-sec" id="howto-fix">
          <h2>{t('For a single fix: a change sheet', '1か所だけ直すとき：変更シート')}</h2>
          <ol className="num-list howto-steps">
            <li>{t('Open Machines > the machine, and press "Download this machine\'s rows".', '「機種一覧」で機種を開き、「この機種の行をダウンロード」を押します。')}</li>
            <li>{t('Copy the row into a copy of the change-sheet template. Write Change in Action and the right value in Value. Keep the ID.', 'その行を変更シートのテンプレート（のコピー）に貼り付け、「操作」に「変更」、「値」に正しい値を書きます。IDはそのままにします。')}</li>
            <li>{t('Fill Reason / source (where the right value comes from) and Requested by.', '「理由・出典」（正しい値の出典）と「依頼者」を書きます。')}</li>
            <li>{t('On Update data, under "Apply a change sheet", choose it, add the manual PDF if you have it, check the preview and publish. Then download the new master as in step 6 above, and keep the sheet in 03_Change sheets.', '「データ更新」の「変更シートを適用」で選び、取説のPDFがあれば添付し、プレビューを確認して公開します。そのあと上の手順6のとおり新しいマスターをダウンロードし、変更シートは 03_Change sheets に保存します。')}</li>
          </ol>
          <p className="howto-text">
            {t('Feedback from sales: check the manual page first. The manual is the source; do not change a value only because someone remembers it differently. If the manual itself is wrong, tell engineering instead.', '営業からの指摘：まず取説のページを確認します。基準は取説です。記憶違いだけで値を変えないでください。取説そのものが間違っている場合は技術部門に連絡します。')}
          </p>
          <p className="btn-row howto-after">
            <button type="button" className="btn btn-sm btn-secondary" onClick={() => void downloadTemplate()}>
              {t('Download the change-sheet template', '変更シートのテンプレートをダウンロード')}
            </button>
          </p>
        </section>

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
        </section>

        <section className="howto-sec" id="howto-rollback">
          <h2>{t('Rolling back', '元に戻す')}</h2>
          <p className="howto-text">
            {t('On Update data, under Versions, press "Roll back to this" next to the version you want back. It becomes the current version again (as a new version, with your name). Then download the new master for 01_Active (and your Claude Project).', '「データ更新」の「版の履歴」で、戻したい版の「この版に戻す」を押します。その版が（新しい版として、更新者の名前付きで）現在の版になります。そのあと 01_Active（と Claude のプロジェクト）用に新しいマスターをダウンロードします。')}
          </p>
        </section>
      </div>
      <Toc />
    </div>
  );
}
