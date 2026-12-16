// How the spec search names a row's source document: a manual, the General Catalog, the Options Guide or a web page.
import { t } from '../i18n';
import { docKind, type SpecRow } from '../lib/specSearch';

/** What a document is, from its number: never "English manual E0002". */
export const docLabel = (doc: string) => {
  const k = docKind(doc);
  if (k === 'catalog') return doc === 'E0701' ? t('General Catalog', '総合カタログ') : t('Catalog', 'カタログ');
  if (k === 'guide') return t('Options Guide', 'オプション説明書');
  if (k === 'web') return t('Web page', 'ウェブページ');
  return k === 'ja' ? t('Japanese manual', '日本語版取説') : t('English manual', '英語版取説');
};
export const docShort = (doc: string) => {
  const k = docKind(doc);
  return k === 'catalog' ? t('catalog', 'カタログ') : k === 'guide' ? t('Options Guide', 'オプション説明書') : k === 'web' ? t('web page', 'ウェブページ') : t('manual', '取説');
};
/** The Options Guide's sections, as the page names them. */
const GUIDE_SECTION: Record<string, [string, string]> = { Tailstock: ['Tailstock section', 'テールストックの項'], 'Parts catchers': ['Parts catcher section', 'パーツキャッチャの項'] };
/** "4800679EBI, page APP-2"; the Options Guide by section; a web page by its address. */
export const pageRef = (doc: string, page: string) => {
  const k = docKind(doc);
  if (k === 'guide') return `Ver.4.0 ${t('(Feb 2024)', '（2024年2月）')}${t(', ', '、')}${GUIDE_SECTION[page] ? t(...GUIDE_SECTION[page]) : page}`;
  if (k === 'web') return `${doc}/${page.replace(/^\//, '')}`;
  return t(`${doc}, page ${page}`, `${doc}、${page}ページ`);
};
/** A short source for lists: "4800679EBI p.APP-2", "Options Guide · Tailstock", "nakamura-tome.com". */
export const srcShort = (doc: string, page: string) => {
  const k = docKind(doc);
  if (k === 'guide') return `${t('Options Guide', 'オプション説明書')} · ${GUIDE_SECTION[page] ? t(...GUIDE_SECTION[page]) : page}`;
  if (k === 'web') return doc;
  return `${doc} p.${page}`;
};
/** The page column of a machine's table. */
export const pageCell = (r: SpecRow) => {
  const k = docKind(r.doc);
  return k === 'guide' ? (GUIDE_SECTION[r.page] ? t(...GUIDE_SECTION[r.page]) : r.page) : k === 'web' ? t('web', 'ウェブ') : r.page;
};

