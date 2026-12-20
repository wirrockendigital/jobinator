import { ref, watch, onMounted, onUnmounted } from 'vue';
import { api } from '../../api.js';

const KEYS = ['Enter', 'Tab', 'Backspace', 'Escape', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'PageUp', 'PageDown', 'Home', 'End'];

// A session of the browser on the server, shown as a picture: polls its state, passes clicks, scrolls and keys on.
// id: a getter, '' while there is none. Leaving the view ends the session: there is no way back to it.
export function useRemote(id) {
  const view = ref({ mode: 'agent', message: '', log: [], found: [], url: '', title: '' });
  const tick = ref(0); // the picture is loaded again with every tick
  const gone = ref(false);
  const base = () => `/browser/sessions/${id()}`;
  let timer, busy = false, typed = '', typeTimer;

  async function refresh() {
    const mine = id();
    if (!mine || busy || document.hidden || gone.value) return;
    busy = true;
    try { const next = await api(base()); if (mine === id()) { view.value = next; tick.value++; } }
    catch (e) { if (e.status === 404 && mine === id()) gone.value = true; }
    finally { busy = false; }
  }
  watch(id, () => { gone.value = false; refresh(); });
  onMounted(() => { refresh(); timer = setInterval(refresh, 700); });
  onUnmounted(() => {
    clearInterval(timer);
    if (id()) api(base(), { method: 'DELETE' }).catch(() => {});
  });

  const send = (body) => api(`${base()}/input`, { method: 'POST', body }).then(refresh).catch(() => {});
  function click(event) {
    const r = event.currentTarget.getBoundingClientRect();
    send({ type: 'click', x: Math.round((event.clientX - r.left) * 1280 / r.width), y: Math.round((event.clientY - r.top) * 800 / r.height) });
  }
  const wheel = (event) => send({ type: 'scroll', dy: Math.max(-5000, Math.min(5000, Math.round(event.deltaY))) });
  function flush() { const text = typed; typed = ''; if (text) send({ type: 'type', text }); }
  function keydown(event) {
    if (event.ctrlKey || event.metaKey || event.altKey || (event.key === 'Tab' && event.shiftKey)) return; // Shift+Tab leaves the picture
    if (KEYS.includes(event.key)) { event.preventDefault(); flush(); send({ type: 'key', key: event.key }); } // preventDefault: Escape must not close the pane
    else if (event.key.length === 1) { event.preventDefault(); typed += event.key; clearTimeout(typeTimer); typeTimer = setTimeout(flush, 300); }
  }
  const frame = () => `/api/v1${base()}/frame?t=${tick.value}`;
  return { view, tick, gone, refresh, send, click, wheel, keydown, frame };
}
