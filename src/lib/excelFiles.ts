/**
 * The master Excel the site hands out, written in the browser with write-excel-file (loaded on demand).
 */
import { isJa } from '../i18n';
import { howToLines, sheetRows, SHEET_COLS, stampLine, type SpecData } from './specSheet';

/** A sheet for write-excel-file. */
interface XSheet {
  sheet: string;
  data: unknown[][];
  columns: { width: number }[];
  stickyRowsCount?: number;
}

/** Today in the browser's own time zone, as YYYY-MM-DD. */
export const localDate = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/** "Spec table 2026-12-15 v12.xlsx" */
export const masterFileName = (date: string, v: number) => `Spec table ${date} v${v}.xlsx`;

/**
 * The master Excel: "Spec table 2026-12-15 v12.xlsx", sheet Specs + "How to edit" (更新方法), whose second line
 * is the version stamp that readStamp() reads back when the file is uploaded again.
 */
export async function downloadMaster(data: SpecData, v: number, info: { at?: string; by?: string; note?: string } = {}) {
  const lang = isJa() ? 'ja' : 'en';
  const rows = sheetRows(data, lang);
  const header = rows[0].map((h) => ({ value: h, fontWeight: 'bold' as const, backgroundColor: '#E8F1EC', wrap: true }));
  const date = localDate(info.at ? new Date(info.at) : new Date());
  const stamp = stampLine(v, date, info.by, info.note, lang);
  const sheets: XSheet[] = [
    { sheet: 'Specs', data: [header, ...rows.slice(1)], columns: SHEET_COLS.map((c) => ({ width: c.w })), stickyRowsCount: 1 },
    { sheet: lang === 'ja' ? '更新方法' : 'How to edit', data: howToLines(stamp, lang), columns: [{ width: 120 }] },
  ];
  const { default: writeXlsxFile } = await import('write-excel-file/browser');
  await writeXlsxFile(sheets as never, {}).toFile(masterFileName(date, v));
}
