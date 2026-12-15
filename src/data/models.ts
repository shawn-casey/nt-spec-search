// Every machine on the Learning Center, in its order: id (its page there) and name as written.
// Spec search uses the names to tell a machine with no manual spec table yet ("no table") from an
// unknown word; specSite.ts maps spec-table names to these ids.

export interface ModelRef {
  id: string;
  name: string;
}

export const MODELS: ModelRef[] = [
  { id: 'as-200', name: 'AS-200' },
  { id: 'as-200l', name: 'AS-200L' },
  { id: 'sc-100', name: 'SC-100' },
  { id: 'sc-100x2', name: 'SC-100X²' },
  { id: 'sc-200-2', name: 'SC-200II' },
  { id: 'sc-200-2l', name: 'SC-200IIL' },
  { id: 'sc-300-2', name: 'SC-300II' },
  { id: 'sc-300-2l', name: 'SC-300IIL' },
  { id: 'sc-450l', name: 'SC-450L' },
  { id: 'wt-100', name: 'WT-100' },
  { id: 'wt-100v', name: 'WT-100V' },
  { id: 'wt-150v', name: 'WT-150V' },
  { id: 'wt-250-2', name: 'WT-250II' },
  { id: 'wt-300', name: 'WT-300' },
  { id: 'wy-100v', name: 'WY-100V' },
  { id: 'wy-150v', name: 'WY-150V' },
  { id: 'wy-250l', name: 'WY-250L' },
  { id: 'nt-flex', name: 'NT-Flex' },
  { id: 'ntj-100', name: 'NTJ-100' },
  { id: 'super-ntj', name: 'Super NTJ' },
  { id: 'tw-30', name: 'TW-30' },
  { id: 'nty3-100v', name: 'NTY³-100V' },
  { id: 'nty3-150v', name: 'NTY³-150V' },
  { id: 'nty3-250', name: 'NTY³-250' },
  { id: 'jx-50', name: 'JX-50' },
  { id: 'jx-200', name: 'JX-200' },
  { id: 'jx-250', name: 'JX-250' },
  { id: 'mx-100', name: 'MX-100' },
  { id: 'rx-50', name: 'RX-50' },
  { id: 'ntrx-300', name: 'NTRX-300' },
  { id: 'ntrx-300l', name: 'NTRX-300L' },
];
