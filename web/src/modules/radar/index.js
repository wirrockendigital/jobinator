import Finds from './Finds.vue';
import JobProfiles from './JobProfiles.vue';
import JobProfile from './JobProfile.vue';

export default {
  id: 'radar',
  views: [
    { id: 'radar', area: 'find', component: Finds }, // found jobs: score, reasons, take or dismiss
    { id: 'jobprofiles', area: 'profiles', component: JobProfiles }, // one card per career goal
    { id: 'jobprofile', area: 'profiles', component: JobProfile, hidden: true }, // #/jobprofile/<id>/<tab>
  ],
};
