import Today from './Today.vue';
import Pipeline from './Pipeline.vue';
import Table from './Table.vue';
import Calendar from './Calendar.vue';
import Evidence from './Evidence.vue';
import Stats from './Stats.vue';
import Import from './Import.vue';

export default {
  id: 'verwaltung',
  views: [
    { id: 'today', area: 'today', component: Today },
    { id: 'pipeline', area: 'applications', component: Pipeline },
    { id: 'table', area: 'applications', component: Table },
    { id: 'calendar', area: 'applications', component: Calendar },
    { id: 'evidence', area: 'applications', component: Evidence },
    { id: 'stats', area: 'applications', component: Stats },
    { id: 'import', area: 'settings', component: Import },
  ],
};
