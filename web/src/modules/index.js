import verwaltung from './verwaltung/index.js';
import stimme from './stimme/index.js';
import studio from './studio/index.js';

export const views = [verwaltung, stimme, studio].flatMap((m) => m.views.map((v) => ({ ...v, module: m.id })));
