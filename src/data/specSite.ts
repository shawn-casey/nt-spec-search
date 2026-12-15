/** The Nakamura-Tome Learning Center: every machine has a page there (layout, axes, options). */
export const LEARNING_CENTER_URL = 'https://nakamura-tome-learning-center.sopumibusiness.workers.dev/';

/** A machine's Learning Center page, from its id (see data/models.ts). */
export const learningCenterPage = (id: string) => `${LEARNING_CENTER_URL}#/model/${id}`;

/** Spec-table machine name → Learning Center model page id, for machines the site has a page for. */
export const SPEC_SITE: Record<string, string> = {
  'AS-200L': 'as-200l',
  'SC-100': 'sc-100',
  'SC-100X2': 'sc-100x2',
  'SC-200IIL': 'sc-200-2l',
  'SC-300II': 'sc-300-2',
  'SC-450L': 'sc-450l',
  'WT-100': 'wt-100',
  'WT-150V': 'wt-150v',
  'WT-250II': 'wt-250-2',
  'WT-300': 'wt-300',
  'WY-100V': 'wy-100v',
  'WY-150V': 'wy-150v',
  'WY-250L': 'wy-250l',
  'NT-Flex': 'nt-flex',
  'Super NTJ': 'super-ntj',
  'NEW TW-30': 'tw-30',
  'NTY3-150V': 'nty3-150v',
  'JX-200': 'jx-200',
  'JX-250': 'jx-250',
  'MX-100': 'mx-100',
  'NTRX-300': 'ntrx-300',
};
