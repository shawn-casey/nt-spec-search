/**
 * The prompt staff give their company Claude with the current master Excel and a new manual. Claude
 * returns the complete master with the changes applied, and the file is uploaded on the Update data page
 * under "Replace the whole table", where every changed row is shown and checked before it goes live.
 * Shown with a Copy button on the How to update page, and written to the shared folder by
 * scripts/make-change-template.mjs. It is also what goes in the instructions of a Claude Project.
 */
export const CLAUDE_PROMPT: { en: string; ja: string } = {
  en: `You are updating the master spec table of Nakamura-Tome Spec Search.

Attached (or in this project):
1. The current master Excel ("Spec table YYYY-MM-DD vN.xlsx"), with the sheets "Specs" and "How to edit" (or 更新方法).
2. One or more new or revised machine manuals (PDF).
My message may also list changes to make.

Task: return the complete master with the values from the new manual(s), and the changes I list, applied.

Rules:
1. Return the complete master as an .xlsx file in the same format: the same sheets in the same order, the same columns with the same headers, and every row, not only the changed ones. Keep all cells as text.
2. Keep every ID exactly as it is. Never renumber an ID, reuse it, or move it to another row.
3. Keep the "How to edit" (更新方法) sheet exactly as it is. Its second line tells Spec Search which version the file was made from.
4. Change only the rows that the new manual or my stated changes affect. Never touch any other row, not even to fix spacing, spelling or formatting.
5. A new value is a new row with an empty ID. Fill Machine, Language (en/ja), Group, Item, Option, Value, Unit, Remarks, Document and Page in the same way as the existing rows of the same kind, and put it after the rows of the same machine and document.
6. Delete a row only when I ask for it, or when the new manual replaces the document the row cites and no longer has that value.
7. Do not edit the Check status, Pair ID or "Other manual" columns (nor Last edited and Check note). Leave them empty on new rows. Spec Search sets them.
8. Copy each value exactly as printed in the manual, with any inch figure in brackets. Never convert units, round or re-format. The unit goes in Unit only.
9. Page: the page number printed on the manual page (for example 1-2, 16-2 or APP-3), not the page number of the PDF file. Document: the manual number (for example 4800000EAA).
10. If the English and Japanese manuals disagree, do not pick one: write the difference in "Conflict note (EN)" and "Conflict note (JA)" and tell me.
11. At the end of the chat (not in the file), list every change, one line each: the ID (or "new row"), machine, item, old value → new value, and the page. Then list anything you were not sure about.`,

  ja: `中村留 Spec Search（仕様検索）の仕様表のマスターを更新してください。

添付ファイル（またはこのプロジェクトのファイル）：
1. 現在のマスターExcel（「Spec table YYYY-MM-DD vN.xlsx」）。シートは「Specs」と「更新方法」（または How to edit）です。
2. 新しい、または改訂された機械の取扱説明書（PDF、1つ以上）。
メッセージに変更内容を書くこともあります。

作業：新しい取説の値と、私が書いた変更を反映した、完全なマスターを返してください。

ルール：
1. 完全なマスターを同じ形式の .xlsx ファイルで返します。同じシートを同じ順番で、同じ列を同じ見出しで、変更した行だけでなくすべての行を含めます。セルはすべて文字列のままにします。
2. IDはすべてそのまま残します。番号の振り直し、再利用、別の行への移動はしません。
3. 「更新方法」（How to edit）シートは一切変えずに残します。2行目は、このファイルがどの版から作られたかを Spec Search に伝えるものです。
4. 変更するのは、新しい取説または私が書いた変更に関係する行だけです。それ以外の行には、スペース・表記・書式の修正であっても触れないでください。
5. 新しい値は、IDを空欄にした新しい行にします。機種・言語（en/ja）・分類・項目・オプション・値・単位・備考・資料番号・ページは、同じ種類の既存の行と同じように書き、同じ機種・同じ資料の行のあとに入れます。
6. 行を削除するのは、私が指示したとき、または新しい取説がその行の資料に置き換わり、その値がもう載っていないときだけです。
7. 「確認状態」「対応行ID」「他言語の取説」の列（「最終編集日」「確認メモ」も）は編集しません。新しい行では空欄にします。これらは Spec Search が設定します。
8. 値は取説に印刷されたとおりに正確に写します。インチの括弧書きも含めます。単位の換算・四捨五入・書式の変更はしません。単位は「単位」の列だけに書きます。
9. ページ：取説のページに印刷されているページ番号（例：1-2、16-2、付録-3）。PDFファイルのページ番号ではありません。資料番号：取説の番号（例：4800000JAA）。
10. 英語版と日本語版の取説で値が違う場合は、どちらかを選ばず、違いを「相違メモ（英）」と「相違メモ（日）」に書いて知らせてください。
11. チャットの最後に（ファイルの中ではなく）、すべての変更を1行に1つずつ一覧にしてください：ID（新しい行なら「新規」）、機種、項目、変更前の値 → 変更後の値、ページ。そのあとに、確信が持てなかった点を書いてください。`,
};
