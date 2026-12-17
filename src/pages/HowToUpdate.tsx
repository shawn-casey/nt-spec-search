import { useState } from 'react';
import { Link } from 'react-router-dom';
import { t } from '../i18n';
import { CLAUDE_PROMPT } from '../lib/aiPrompt';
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
    ['howto-steps', t('The 5 steps', '5つの手順')],
    ['howto-prompt', t('The Claude prompt', 'Claude 用プロンプト')],
    ['howto-checks', t('What the site checks', 'サイトが確認すること')],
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
          <p className="lead">{t('Your company Claude edits the Excel. Spec Search shows and checks every change. You publish.', '社内の Claude がExcelを編集し、Spec Search がすべての変更を表示・確認します。最後にあなたが公開します。')}</p>
        </div>

        <p className="callout callout-danger howto-rule">
          <strong>{t('Do not edit the Excel by hand.', 'Excelは手で編集しないでください。')}</strong>{' '}
          {t('Excel can quietly change values (1-2 becomes a date). For a single fix, write the change in your message to Claude.', 'Excelが値を勝手に変えることがあります（1-2 が日付になるなど）。1か所だけ直すときも、Claude へのメッセージにその変更を書きます。')}
        </p>

        <section className="howto-sec" id="howto-steps">
          <h2>{t('The 5 steps', '5つの手順')}</h2>
          <ol className="num-list howto-steps">
            <li>
              {t('On ', '')}
              {update}
              {t(', download the current Excel.', ' で現在のExcelをダウンロードします。')}
            </li>
            <li>{t('Give it and the new manual PDF(s) to your company Claude with the prompt below. Claude returns the full updated Excel and lists its changes.', 'そのExcelと新しい取説のPDFを、下のプロンプトと一緒に社内の Claude に渡します。Claude は更新したExcel（全行入り）を返し、変更の一覧を書きます。')}</li>
            <li>{t('On Update data, upload that Excel. Add the manual PDF(s) too, if you have them, so each new value is looked for on its page.', '「データ更新」でそのExcelをアップロードします。取説のPDFがあれば添付すると、新しい値をそのページで照合します。')}</li>
            <li>{t("Check the changes. They should match Claude's list. Look at any ⚠ row and any red warning.", '変更内容を確認します。Claude の一覧と合っているか、⚠ の行や赤い警告がないかを見ます。')}</li>
            <li>{t('Write what changed and your name, and press Publish. Optional: download the new Excel and save it in the shared folder.', '変更内容と氏名を書いて「公開する」を押します。任意：新しいExcelをダウンロードして共有フォルダに保存します。')}</li>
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
            <p className="callout-title">{t('Set up a Claude Project once (saves repeating this)', 'Claude のプロジェクトを一度作る（毎回の準備を省けます）')}</p>
            <ul>
              <li>{t('Create a project in Claude, for example "Spec table updates".', 'Claude でプロジェクトを作ります（例：「仕様表の更新」）。')}</li>
              <li>{t('Instructions: paste the prompt above.', '指示：上のプロンプトを貼り付けます。')}</li>
              <li>{t('Files: add the current Excel.', 'ファイル：現在のExcelを追加します。')}</li>
              <li>{t('Each update is then a new chat: attach the new manual PDF and write "Here is the new manual".', 'あとは更新のたびに新しいチャットで、新しい取説のPDFを添付して「新しい取説です」と書くだけです。')}</li>
              <li>
                <strong>{t('After every publish, replace the Excel in the project with the new one.', '公開するたびに、プロジェクトのExcelを新しいものに入れ替えてください。')}</strong>{' '}
                {t('Otherwise Spec Search will warn that the upload would undo newer changes.', 'そうしないと Spec Search が「新しい変更を元に戻してしまう」と警告します。')}
              </li>
            </ul>
          </div>
        </section>

        <section className="howto-sec" id="howto-checks">
          <h2>{t('What the site checks for you', 'サイトが確認すること')}</h2>
          <ul className="howto-list">
            <li>{t('Every changed, added and removed row is shown before anything goes live.', '変更・追加・削除されたすべての行を、公開前に表示します。')}</li>
            <li>{t('The site sets the check status itself. A status changed in the file is ignored and listed.', '確認状態はサイトが設定します。ファイルで確認状態を変えても無視され、一覧に表示されます。')}</li>
            <li>{t('If the file was made from an older Excel, the rows it would undo are shown in red, and you must tick a box to publish.', 'ファイルが古いExcelから作られている場合、元に戻してしまう行が赤で表示され、公開にはチェックが必要です。')}</li>
            <li>{t('If the file does not say which version it came from, an amber note asks you to check carefully.', 'どの版から作られたかが分からない場合は、注意して確認するよう黄色の注意が出ます。')}</li>
            <li>{t('Every publish needs a note and your name, and is kept as a version.', '公開には変更内容と氏名が必要で、版として保存されます。')}</li>
          </ul>
          <table className="data-table howto-marks">
            <tbody>
              <tr>
                <th scope="row">
                  <span className="spec-mark is-ok">✓</span>
                </th>
                <td>{t('The value and item name are on the cited PDF page.', '値と項目名がPDFの該当ページにありました。')}</td>
              </tr>
              <tr>
                <th scope="row">
                  <span className="spec-mark is-warn">⚠</span>
                </th>
                <td>{t('Not found on that page. Look at the page, then tick the box to publish.', 'そのページで見つかりませんでした。ページを確認してから、チェックを入れて公開します。')}</td>
              </tr>
              <tr>
                <th scope="row">
                  <span className="spec-mark is-none">–</span>
                </th>
                <td>{t('No PDF attached for that document.', 'その資料のPDFが添付されていません。')}</td>
              </tr>
            </tbody>
          </table>
          <p className="small muted howto-after">{t('✓ means the figures are on the page, not that they are in the right cell. Always read the changes.', '✓ は数字がページにあることを示すだけで、正しいセルの値とまでは言えません。変更内容は必ず目で確認してください。')}</p>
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
            {t('On Update data, under Version history, press "Roll back to this" next to the version you want. It becomes current again, as a new version with your name.', '「データ更新」の「版の履歴」で、戻したい版の「この版に戻す」を押します。その版が、あなたの名前付きの新しい版として現在の版になります。')}
          </p>
        </section>
      </div>
      <Toc />
    </div>
  );
}
