import { shallowRef } from 'vue';

// The pane that slides out on the right, beside every page: a component with its props, or nothing.
// openPane(Component, { title, wide, ...props }); the component may emit 'close'.
export const pane = shallowRef(null);
export const openPane = (component, props = {}) => { pane.value = { component, props }; };
export const closePane = () => { pane.value = null; };
