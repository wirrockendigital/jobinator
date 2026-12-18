// Views with unsaved work register a check; App.vue asks them all on every address change.
// A check returns false to refuse leaving (and may ask the person first).
export const guard = { checks: new Set(), ok() { return [...this.checks].every((check) => check()); } };
