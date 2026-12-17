import verwaltung from './verwaltung/index.js';
import stimme from './stimme/index.js';
import studio from './studio/index.js';
import postfach from './postfach/index.js';

export const views = [verwaltung, stimme, studio, postfach].flatMap((m) => m.views.map((v) => ({ ...v, module: m.id })));
