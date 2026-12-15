// Catalog size figures, shown when a machine has no manual spec table here yet ("no table").
// Copied from the Learning Center. From the General Catalog E0701 (Dec 2024) unless noted; newer models from
// Nakamura distributor spec pages (Methods Machine Tools, MTDCNC). All in mm.
// null = not published in the sources above (the note then gives no figures).

export interface Spec {
  maxDia: number | null; // max turning diameter
  maxDiaNote?: string; // e.g. "tool spindle 280 / lower turret 220"
  maxLen: number | null; // max turning length
  bar: number | null; // standard L-spindle bar capacity
  barOp?: number; // largest optional bar capacity
  chuck?: string; // inches, as printed
  src: 'cat' | 'web';
}

const S = (maxDia: number | null, maxLen: number | null, bar: number | null, barOp?: number, chuck?: string, src: Spec['src'] = 'cat', maxDiaNote?: string): Spec => ({
  maxDia,
  maxLen,
  bar,
  barOp,
  chuck,
  src,
  maxDiaNote,
});

export const SPECS: Record<string, Spec> = {
  'as-200': S(290, 300, 65, 71, '8"'),
  'as-200l': S(290, 570, 65, 71, '8"'),
  'sc-100': S(230, 400, 51, undefined, '6"'),
  'sc-100x2': S(195, 400, 51, undefined, '6"'),
  'sc-200-2': S(390, 317.8, 65, 71, '8" / 10"'),
  'sc-200-2l': S(390, 522.8, 65, 71, '8" / 10"'),
  'sc-300-2': S(360, 635, 71, 89, '10"'),
  'sc-300-2l': S(360, 1135, 71, 89, '10"'),
  'sc-450l': S(480, 1520, 81, 89, '12" / 15" / 18"'),
  'wt-100': S(190, 503, 42, undefined, '6"'),
  'wt-100v': S(null, null, null),
  'wt-150v': S(null, null, null),
  'wt-250-2': S(250, 555, 65, undefined, '8"'),
  'wt-300': S(270, 780, 65, 102, '8" / 12"'),
  'wy-100v': S(200, 588, 42, 65, '6"'),
  'wy-150v': S(225, 685, 51, 80, '6" / 8"'),
  'wy-250l': S(225, 910, 65, 80, '8"'),
  'nt-flex': S(150, 250, 32, 38, '5"'),
  'ntj-100': S(175, 678, 51, 65, '6"'),
  'super-ntj': S(190, 620, 65, undefined, '6"'),
  'tw-30': S(335, 300, 71, undefined, '10"', 'cat', '335 (op. large swing 400)'),
  'nty3-100v': S(200, 588, 42, 65, '6"'),
  'nty3-150v': S(225, 685, 51, 80, '6" / 8"', 'web'),
  'nty3-250': S(225, 905.5, 65, 80, '8"', 'cat'),
  'jx-50': S(280, 650, 42, undefined, '5" / 6"', 'web', 'tool spindle 280 / lower turret 220'),
  'jx-200': S(325, 1058, 65, 80, '6" / 8"', 'cat', 'tool spindle 325 / lower turret 255'),
  'jx-250': S(320, 1650, 65, 90, '8"–15"'),
  'mx-100': S(305, 834, 51, 65, '8"'),
  'rx-50': S(null, null, null),
  'ntrx-300': S(640, 1100, 65, 90, '8" / 10"'),
  'ntrx-300l': S(640, 1600, 65, 90, '8" / 10"'),
};
