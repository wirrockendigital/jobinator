import Browser from './Browser.vue';
import Bookmark from './Bookmark.vue';

export default {
  id: 'browser',
  views: [
    { id: 'browser', area: 'browser', component: Browser, hidden: true }, // the built-in browser, opened by the globe in the top bar; an area of its own: no rail entry lights up
    { id: 'bookmark', area: 'find', component: Bookmark, hidden: true }, // filled by the bookmarklet
  ],
};
