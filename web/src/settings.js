import { ref } from 'vue';

// Ids of the enabled modules (App.vue fills it): the settings start page and its navigation list only what is on.
export const modulesOn = ref(null);

const I = {
  search: 'M11 4a7 7 0 100 14 7 7 0 000-14M16 16l5 5', globe: 'M12 3a9 9 0 100 18 9 9 0 000-18M3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18',
  bell: 'M6 16V11a6 6 0 0112 0v5l1.5 2h-15zM10 20a2 2 0 004 0', spark: 'M12 3l2 6 6 2-6 2-2 6-2-6-6-2 6-2z', target: 'M12 4a8 8 0 100 16 8 8 0 000-16M12 9a3 3 0 100 6 3 3 0 000-6',
  mail: 'M3 6h18v12H3zM3 7l9 7 9-7', cal: 'M4 6h16v14H4zM4 10h16M8 3v4M16 3v4', toggle: 'M8 7h8a5 5 0 010 10H8A5 5 0 018 7M8 10a2 2 0 100 4 2 2 0 000-4',
  shield: 'M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z', key: 'M8 14a4 4 0 110-8 4 4 0 010 8M11 11l9 9M17 17l2-2', down: 'M12 4v12M7 11l5 5 5-5M5 20h14',
  sync: 'M4 12a8 8 0 0114-5l2-2v6h-6l2-2a5 5 0 00-9 3M20 12a8 8 0 01-14 5l-2 2v-6h6l-2 2a5 5 0 009-3', link: 'M10 14a4 4 0 005.7 0l3-3a4 4 0 00-5.7-5.7l-1 1M14 10a4 4 0 00-5.7 0l-3 3a4 4 0 005.7 5.7l1-1',
  bolt: 'M13 3L5 14h6l-1 7 8-11h-6z', pen: 'M4 20h4L19 9l-4-4L4 16zM13 7l4 4',
};

// The settings in their groups. module: the row is hidden while that module is off. to: where the page is (alte Adressen like #/accounts keep working).
export const GROUPS = [
  { id: 'find', rows: [
    { id: 'jobprofiles', icon: I.search, module: 'radar' }, { id: 'sources', icon: I.globe, module: 'quellen' }, { id: 'alerts', icon: I.bell, module: 'quellen' }] },
  { id: 'write', rows: [{ id: 'ai', icon: I.spark }, { id: 'docs', icon: I.pen, module: 'studio' }, { id: 'scoutProfiles', icon: I.target, module: 'scout' }] },
  { id: 'accounts', rows: [
    { id: 'accounts', icon: I.mail, module: 'postfach' }, { id: 'davSettings', icon: I.cal, module: 'dav' },
    { id: 'linksSettings', icon: I.link, module: 'links' }, { id: 'automation', icon: I.bolt, module: 'automation' }] },
  { id: 'app', rows: [{ id: 'general', icon: I.globe }, { id: 'features', icon: I.toggle }, { id: 'security', icon: I.shield }, { id: 'keys', icon: I.key }] },
  { id: 'data', rows: [{ id: 'import', icon: I.down }, { id: 'abgleich', icon: I.sync, module: 'abgleich' }] },
];
export const groups = () => GROUPS.map((g) => ({ ...g, rows: g.rows.filter((r) => !r.module || modulesOn.value?.includes(r.module)) })).filter((g) => g.rows.length);
