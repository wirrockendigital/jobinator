import verwaltung from './verwaltung/index.js';

export const views = [verwaltung].flatMap((m) => m.views.map((v) => ({ ...v, module: m.id })));
