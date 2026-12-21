import Today from './Today.vue';
import Pipeline from './Pipeline.vue';
import Calendar from './Calendar.vue';
import Reports from './Reports.vue';
import Import from './Import.vue';

export default {
  id: 'verwaltung',
  views: [
    { id: 'today', area: 'today', component: Today },
    { id: 'pipeline', area: 'applications', component: Pipeline },
    { id: 'table', area: 'applications', component: Pipeline, hidden: true }, // #/table/<group>: the same page in its list view
    { id: 'calendar', area: 'calendar', component: Calendar },
    { id: 'reports', area: 'reports', component: Reports }, // overview and proof for the job office
    { id: 'import', area: 'settings', component: Import },
  ],
};
