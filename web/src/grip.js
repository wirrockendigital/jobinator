import { ref } from 'vue';

// The handle on the left edge of a pane at the right edge of the window (CV preview, browser info): drag it or use the arrow keys.
// The width is kept per pane in localStorage under `key`.
export function useGrip(key, start) {
  const width = ref(Number(localStorage.getItem(key)) || start);
  const clamp = (w) => Math.round(Math.min(innerWidth * 0.6, Math.max(320, w)));
  const keep = () => localStorage.setItem(key, width.value);
  const grab = (e) => {
    e.preventDefault(); // else a text selection starts and Chrome cancels the pointer
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const drag = (e) => { if (e.currentTarget.hasPointerCapture(e.pointerId)) width.value = clamp(innerWidth - e.clientX); };
  const nudge = (e) => {
    const d = { ArrowLeft: 40, ArrowRight: -40 }[e.key];
    if (!d) return;
    e.preventDefault();
    width.value = clamp(width.value + d);
    keep();
  };
  return { width, grab, drag, keep, nudge };
}
