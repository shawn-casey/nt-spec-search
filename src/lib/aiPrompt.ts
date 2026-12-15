/**
 * The prompt staff give Genspark (or any AI assistant) with a new manual's spec pages and the
 * change-sheet template. It fills the "Changes" sheet with one Add row per value.
 * Shown with a Copy button on the How to update page.
 */
export const AI_PROMPT: { en: string; ja: string } = {
  en: `You are filling in a change sheet for the Nakamura-Tome Spec Search table.

Attached:
1. The spec-table pages of a machine manual (PDF).
2. The change-sheet template (Excel, sheet "Changes").
3. Optional: rows of a machine already in Spec Search ("Download this machine's rows"), as an example of the naming.

Task: put every value of the manual's machine specification table into the "Changes" sheet as Add rows. Only that table: skip separate tables such as optional features, chuck cylinder pressure areas, or spindle and motor combinations.

Rules:
1. One row per value cell. Action: Add. ID: leave empty. Skip cells that are empty.
2. When a table row has several value columns (for example φ42 / φ51 (OP) / φ65 (OP), or 12ST / 15ST), write one row per column and put that column's heading in Option, exactly as printed. When one value spans all the columns, write one row and leave Option empty.
3. Machine: the model name as printed in the table heading (for example XX-100). The same on every row.
4. Edition: leave empty, unless the manual has separate tables for different variants of the machine; then write the variant's name.
5. Language: en for an English manual, ja for a Japanese manual. (In the document number, J at position 8 means Japanese.)
6. Group: the section name in the left column of the table (for example Capacity, L-spindle, C-axis (option)), as printed. It applies to every row of the block it labels; the name is often printed in the middle of its block, so use the table's lines to see where a block starts and ends.
7. Item: the item name as printed. When an item is split into sub-items (for example Pressure, then Max. and Min.), join them with a space: "Pressure Max.". When a long item name is broken over two lines, write it as one name.
8. Value: copy the cell exactly as printed, with any inch or gallon figure in brackets (for example 50 [1.97] or 300 (11.81)) and words such as Within, to, Max. or 以内. Do not convert, round, re-format or complete anything. A cell that shows - or — is written as -.
9. Unit: the unit column only (for example mm [in], min-1, kW). Never put the unit in Value, and never put a value in Unit.
10. Remarks: the remark column as printed, with footnote marks such as 1) or 2) 3). Leave it empty when the remark column is empty.
11. Document: the manual number (for example 4800000EAA). The same on every row.
12. Page: the page number printed on that page (for example 16-2, APP-3 or 付録-3), not the page number of the PDF file.
13. Copy text exactly: no translation, no corrections, no extra words. Skip the table's header row and the footnote texts under the table.
14. When a cell is unclear (hard to read, or you are not sure which item or column it belongs to), write your best reading and put CHECK at the start of Remarks. Never guess silently.
15. Reason / source: New manual <document number>. Requested by: leave empty.

Output: only the "Changes" sheet, as an Excel file (.xlsx), with the template's header row and all cells as text. No other sheets, no summary.`,

  ja: `中村留 Spec Search（仕様検索）の仕様表に追加する「変更シート」を作成してください。

添付ファイル：
1. 機械の取扱説明書の仕様表のページ（PDF）
2. 変更シートのテンプレート（Excel、シート名「Changes」）
3. 任意：Spec Search にすでにある機種の行（「この機種の行をダウンロード」）。項目名の書き方の例です。

作業：取説の機械仕様の表にあるすべての値を、「Changes」シートに「追加」（Add）の行として入力してください。対象はその表だけです。付加機械仕様（オプション）の表、チャックシリンダの受圧面積の表、主軸とモータの組み合わせの表などの別の表は入れません。

ルール：
1. 値のセル1つにつき1行。操作（Action）は Add、ID は空欄。空のセルは飛ばします。
2. 表の1行に値の列が複数ある場合（例：φ42 / φ51 (OP) / φ65 (OP)、12ST / 15ST）は、列ごとに1行にし、その列の見出しを印刷どおりに「オプション」（Option）に書きます。1つの値がすべての列にまたがっている場合は1行にし、オプションは空欄にします。
3. 機種（Machine）：表の見出しに印刷されている機種名（例：XX-100）。全行同じです。
4. 版・仕様（Edition）：空欄。ただし、取説に機械のバリエーションごとの別々の表がある場合は、そのバリエーション名を書きます。
5. 言語（Language）：英語版の取説は en、日本語版は ja。（資料番号の8文字目が J なら日本語版です。）
6. 分類（Group）：表の左の列にある区分名（例：能力、容量／L側主軸／C軸 (オプション)）を印刷どおりに。その区分の枠に入る全行に同じ分類を書きます。区分名は枠の縦の中央に印刷されていることが多いので、表の罫線で区分の始まりと終わりを確かめてください。
7. 項目（Item）：印刷どおりの項目名。項目が細分されている場合（例：「使用圧力」の下に「最高」「最低」）は、スペースでつないで「使用圧力 最高」とします。長い項目名が2行に分かれている場合は、1つの名前として書きます。
8. 値（Value）：セルを印刷どおりに正確に写します。インチやガロンの括弧書き（例：50 [1.97]、300 (11.81)）や「以内」「~」「Max.」などの語も含めます。換算・四捨五入・書式の変更・補完はしません。「-」「—」だけのセルは - と書きます。
9. 単位（Unit）：単位の列だけ（例：mm、min-1、kW）。値に単位を入れない。単位の列に値を入れない。
10. 備考（Remarks）：備考の列を印刷どおりに。1) や 2) 3) などの注記番号も含めます。備考が空なら空欄。
11. 資料番号（Document）：取説の番号（例：4800000JAA）。全行同じです。
12. ページ（Page）：そのページに印刷されているページ番号（例：16-2、付録-3、APP-3）。PDFファイルのページ番号ではありません。
13. 文字は正確に写します。翻訳・修正・言葉の追加はしません。表の見出し行と、表の下の注記の本文は入れません。
14. 読みにくいセルや、どの項目・どの列の値かはっきりしないセルは、いちばん確からしい読みを書いたうえで、備考の先頭に CHECK と書きます。黙って推測しないでください。
15. 理由・出典（Reason / source）：New manual <資料番号>。依頼者（Requested by）：空欄。

出力：「Changes」シートだけを Excel ファイル（.xlsx）で。テンプレートの見出し行をそのまま使い、すべてのセルを文字列にします。他のシートや説明文は不要です。`,
};
