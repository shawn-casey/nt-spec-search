/**
 * The shared folder staff keep the spec-table files in, and its README.
 * Used by the How to update page and by scripts/make-change-template.mjs.
 */
export const FOLDERS: { name: string; en: string; ja: string }[] = [
  { name: '01_Active', en: 'The current master Excel (one file only). Download the new one from Spec Search after every publish.', ja: '現在のマスターExcel（1ファイルだけ）。公開するたびに Spec Search から新しいものをダウンロードします。' },
  { name: '02_Inbox', en: 'New manuals (PDF), notes and feedback from sales waiting to be worked on.', ja: '新しい取説（PDF）、メモ、営業からの指摘など、これから作業するもの。' },
  { name: '03_Change sheets', en: 'Every change sheet after it has been published, and Claude\'s list of changes for each update. Keep them; they are the record of what changed and why.', ja: '公開済みの変更シートと、更新ごとの Claude の変更一覧。何をなぜ変えたかの記録なので、消さずに残します。' },
  { name: '04_Backup', en: 'Old master Excel files, with their date in the name.', ja: '古いマスターExcel（ファイル名に日付入り）。' },
  { name: '05_Templates', en: 'The change-sheet template and the Claude prompt.', ja: '変更シートのテンプレートと Claude 用プロンプト。' },
];

export const README_SHARED = `Spec Search: updating the spec table
Spec Search 仕様表の更新

==============================
ENGLISH
==============================

Folders
${FOLDERS.map((f) => `  ${f.name.padEnd(18)} ${f.en}`).join('\n')}

Never edit the master Excel by hand.

Update from a new manual (the usual way)
  1. Spec Search > Update data > "Download the master Excel" (or take it from 01_Active).
     Keep its "How to edit" sheet: it says which version the file was made from.
  2. Give Claude the master and the new manual PDF(s) with "Claude prompt (EN).txt" from 05_Templates.
     It returns the complete master with the changes, and lists every change at the end of the chat.
  3. Spec Search > Update data > "Replace the whole table": upload the file Claude returned,
     and add the manual PDF(s).
  4. Read the preview: the changed rows, the PDF check marks, and any red "would undo" warning.
       ✓  the value was found on the cited PDF page
       ⚠  it was not found: look at the page before publishing
       –  no PDF was attached for that document
  5. Write a short note and your name, and press Publish.
  6. Press "Download the new master", put it in 01_Active and move the old master to 04_Backup.
     Save Claude's list of changes in 03_Change sheets.

A single fix
  Copy "Change sheet template.xlsx" from 05_Templates, write one row per change (Change, Add or Remove;
  Machines > the machine > "Download this machine's rows" shows the IDs), and upload it under
  "Apply a change sheet". Then download the new master as in step 6, and keep the sheet in 03_Change sheets.

Something went wrong? Update data > Versions > "Roll back to this" brings back any earlier version.

==============================
日本語
==============================

フォルダ
${FOLDERS.map((f) => `  ${f.name.padEnd(18)} ${f.ja}`).join('\n')}

マスターのExcelは手で編集しないでください。

新しい取説で更新する（通常の手順）
  1. Spec Search の「データ更新」>「マスターのExcelをダウンロード」（または 01_Active から）。
     「更新方法」シートは残します。どの版から作ったファイルかが書かれています。
  2. マスターと新しい取説のPDFを、05_Templates の「Claude prompt (JA).txt」と一緒に Claude に渡します。
     変更を反映した完全なマスターが返り、チャットの最後に変更の一覧が出ます。
  3. 「データ更新」>「表全体を置き換える」で、Claude が返したファイルをアップロードし、
     取説のPDFも添付します。
  4. プレビューを確認します：変更された行、PDF照合のマーク、赤い「元に戻してしまう」警告。
       ✓  PDFの該当ページで値を確認できた
       ⚠  確認できなかった：公開前にページを見てください
       –  その資料のPDFが添付されていない
  5. 短いメモと氏名を書いて「公開する」を押します。
  6. 「新しいマスターをダウンロード」を押し、01_Active に入れ、古いマスターは 04_Backup に移します。
     Claude の変更一覧は 03_Change sheets に保存します。

1か所だけ直す
  05_Templates の「Change sheet template.xlsx」をコピーし、1行に1つの変更（変更・追加・削除）を書いて
  （IDは「機種一覧」>機種>「この機種の行をダウンロード」で確認）、「変更シートを適用」でアップロードします。
  そのあと手順6のとおり新しいマスターをダウンロードし、変更シートは 03_Change sheets に保存します。

うまくいかなかったときは、「データ更新」>「版の履歴」>「この版に戻す」でいつでも前の版に戻せます。
`;
