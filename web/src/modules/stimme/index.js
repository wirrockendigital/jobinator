import Me from './Me.vue';
import Stimme from './Stimme.vue';

// "Ich" is the one entry; the old page stays reachable at #/stimme
export default { id: 'stimme', views: [{ id: 'me', area: 'me', component: Me }, { id: 'stimme', area: 'me', component: Stimme, hidden: true }] };
