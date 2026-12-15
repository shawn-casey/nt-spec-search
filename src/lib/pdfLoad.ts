/**
 * pdf.js for the Update data page: loaded only there, on demand (it is large).
 */
import * as pdfjs from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { extractPdf, type PdfDoc } from './pdfCheck';

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

export async function readPdfFile(file: File, known: string[] = []): Promise<PdfDoc> {
  return extractPdf(pdfjs as unknown as Parameters<typeof extractPdf>[0], await file.arrayBuffer(), file.name, known);
}
