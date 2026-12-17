// Writes the files for the shared folder's 05_Templates into src/data/private/templates/ (git-ignored):
//   Change sheet template.xlsx   the Changes sheet with 3 example rows, and Instructions (EN/JA)
//   README (shared folder).txt   the folder layout and the steps (EN/JA)
//   Claude prompt (EN).txt, Claude prompt (JA).txt   for updating the master from a new manual
//   npm run specs:templates
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import writeXlsxFile from 'write-excel-file/node';
import { CLAUDE_PROMPT } from '../src/lib/aiPrompt.ts';
import { templateSheets } from '../src/lib/changeSheet.ts';
import { README_SHARED } from '../src/lib/sharedFolder.ts';

const dir = fileURLToPath(new URL('../src/data/private/templates/', import.meta.url));
mkdirSync(dir, { recursive: true });
await writeXlsxFile(templateSheets(), {}).toFile(`${dir}Change sheet template.xlsx`);
writeFileSync(`${dir}README (shared folder).txt`, README_SHARED.replace(/\n/g, '\r\n'));
writeFileSync(`${dir}Claude prompt (EN).txt`, CLAUDE_PROMPT.en.replace(/\n/g, '\r\n'));
writeFileSync(`${dir}Claude prompt (JA).txt`, CLAUDE_PROMPT.ja.replace(/\n/g, '\r\n'));
console.log(`Wrote the templates to ${dir}`);
