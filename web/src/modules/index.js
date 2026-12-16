import verwaltung from './verwaltung/index.js';
import stimme from './stimme/index.js';

export const views = [verwaltung, stimme].flatMap((m) => m.views.map((v) => ({ ...v, module: m.id })));
