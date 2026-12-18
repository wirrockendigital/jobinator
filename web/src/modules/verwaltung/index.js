import Today from './Today.vue';
import Pipeline from './Pipeline.vue';
import Table from './Table.vue';
import Calendar from './Calendar.vue';
import Evidence from './Evidence.vue';
import Reports from './Reports.vue';
import Stats from './Stats.vue';
import Import from './Import.vue';

export default {
  id: 'verwaltung',
  views: [
    { id: 'today', area: 'today', component: Today },
    { id: 'pipeline', area: 'applications', component: Pipeline },
    { id: 'table', area: 'applications', component: Table },
    { id: 'reports', area: 'applications', component: Reports }, // statistics and the evidence list, switched
    { id: 'calendar', area: 'applications', component: Calendar, hidden: true },
    { id: 'evidence', area: 'applications', component: Evidence, hidden: true },
    { id: 'stats', area: 'applications', component: Stats, hidden: true },
    { id: 'import', area: 'settings', component: Import },
  ],
};
