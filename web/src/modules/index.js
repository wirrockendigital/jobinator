import verwaltung from './verwaltung/index.js';
import stimme from './stimme/index.js';
import studio from './studio/index.js';
import postfach from './postfach/index.js';
import radar from './radar/index.js';
import quellen from './quellen/index.js';
import browser from './browser/index.js';

export const views = [verwaltung, stimme, studio, postfach, radar, quellen, browser].flatMap((m) => m.views.map((v) => ({ ...v, module: m.id })));
