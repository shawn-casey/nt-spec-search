/** The shared folder staff keep the spec-table files in, shown on the How to update page. */
export const FOLDERS: { name: string; en: string; ja: string }[] = [
  { name: '01_Active', en: 'The current Excel (one file only).', ja: '現在のExcel（1ファイルだけ）。' },
  { name: '02_Inbox', en: 'New manuals (PDF) and feedback waiting to be worked on.', ja: 'これから作業する新しい取説（PDF）や指摘。' },
  { name: '03_Backup', en: "Old Excel files (the date is in the name), and Claude's list of changes for each update.", ja: '古いExcel（ファイル名に日付入り）と、更新ごとの Claude の変更一覧。' },
];
