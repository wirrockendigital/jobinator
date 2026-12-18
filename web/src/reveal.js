// v-reveal on a message: scrolls it into view when it gets text, so it is seen next to the button that caused it
export const vReveal = {
  mounted: (el) => el.textContent.trim() && el.scrollIntoView({ block: 'center', behavior: 'smooth' }),
  updated: (el) => el.textContent.trim() && el.scrollIntoView({ block: 'center', behavior: 'smooth' }),
};
