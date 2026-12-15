/**
 * The shared folder staff keep the spec-table files in, and its README.
 * Used by the How to update page and by scripts/make-change-template.mjs.
 */
export const FOLDERS: { name: string; en: string; ja: string }[] = [
  { name: '01_Active', en: 'The current master Excel (one file only). Downloaded from Spec Search after every publish.', ja: '現在のマスターExcel（1ファイルだけ）。公開するたびに Spec Search からダウンロードされます。' },
  { name: '02_Inbox', en: 'New manuals (PDF), notes and feedback from sales waiting to be worked on.', ja: '新しい取説（PDF）、メモ、営業からの指摘など、これから作業するもの。' },
  { name: '03_Change sheets', en: 'Every change sheet after it has been published. Keep them; they are the record of what changed and why.', ja: '公開済みの変更シート。何をなぜ変えたかの記録なので、消さずに残します。' },
  { name: '04_Backup', en: 'Old master Excel files, with their date in the name.', ja: '古いマスターExcel（ファイル名に日付入り）。' },
  { name: '05_Templates', en: 'The change-sheet template and the AI prompt.', ja: '変更シートのテンプレートとAI用プロンプト。' },
];

export const README_SHARED = `Spec Search: updating the spec table
Spec Search 仕様表の更新

==============================
ENGLISH
==============================

Folders
${FOLDERS.map((f) => `  ${f.name.padEnd(18)} ${f.en}`).join('\n')}

Never edit the master Excel by hand. Every change goes through a change sheet.

Steps
  1. Copy "Change sheet template.xlsx" from 05_Templates and give it a name,
     for example "2026-12-15 WT-100 weight.xlsx".
  2. Fill the Changes sheet, one row per change (Change, Add or Remove).
     - Fix a value: in Spec Search, Machines > the machine > "Download this machine's rows",
       copy the row into your change sheet, write Change in Action and the new value.
     - New machine: give Genspark (or another AI assistant) the manual's spec pages, the template
       and the AI prompt from 05_Templates; it fills the Add rows. Or type them in.
     - Feedback from sales: check the manual page first, then write the change.
     Fill Reason / source and Requested by.
  3. Spec Search > Update data > "Apply a change sheet": upload the change sheet,
     and the manual PDF if you have it.
  4. Fix any problems it lists, then check the preview:
       ✓  the value was found on the cited PDF page
       ⚠  it was not found: look at the page before publishing
       –  no PDF was attached for that document
  5. Write a short note and press Publish. The new master Excel downloads by itself
     ("Spec table YYYY-MM-DD vN.xlsx").
  6. Move the old master from 01_Active to 04_Backup, put the new one in 01_Active,
     and move your change sheet to 03_Change sheets.

Something went wrong? Update data > Versions > "Roll back to this" brings back any earlier version.

==============================
日本語
==============================

フォルダ
${FOLDERS.map((f) => `  ${f.name.padEnd(18)} ${f.ja}`).join('\n')}

マスターのExcelは直接編集しないでください。変更はすべて変更シートで行います。

手順
  1. 05_Templates の「Change sheet template.xlsx」をコピーし、名前を付けます。
     例：「2026-12-15 WT-100 質量.xlsx」
  2. Changes シートに、1行に1つの変更（変更・追加・削除）を書きます。
     - 値の修正：Spec Search の「機種一覧」で機種を開き「この機種の行をダウンロード」。
       その行を変更シートにコピーし、操作に「変更」、新しい値を書きます。
     - 新しい機種：Genspark（または他のAIアシスタント）に、取説の仕様表のページ・テンプレート・
       05_Templates のAI用プロンプトを渡すと、追加の行を作ってくれます。手入力でもかまいません。
     - 営業からの指摘：まず取説のページを確認してから変更を書きます。
     「理由・出典」と「依頼者」も書きます。
  3. Spec Search の「データ更新」>「変更シートを適用」で変更シートをアップロードします。
     取説のPDFがあれば一緒に添付します。
  4. 問題が表示されたら直してから、プレビューを確認します：
       ✓  PDFの該当ページで値を確認できた
       ⚠  確認できなかった：公開前にページを見てください
       –  その資料のPDFが添付されていない
  5. 短いメモを書いて「公開する」を押します。新しいマスターExcel
     （「Spec table YYYY-MM-DD vN.xlsx」）が自動でダウンロードされます。
  6. 01_Active の古いマスターを 04_Backup に移し、新しいマスターを 01_Active に入れ、
     変更シートを 03_Change sheets に移します。

うまくいかなかったときは、「データ更新」>「版の履歴」>「この版に戻す」でいつでも前の版に戻せます。
`;
