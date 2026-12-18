// Company facts: always suggestions with a source, a date and a confidence. Only a human accepts them.
export const TOPICS = ['profile', 'culture', 'benefits', 'contacts', 'press', 'reviews', 'salary', 'register', 'finance'];
export const CONFIDENCE = ['high', 'medium', 'low'];
export const KINDS = ['web', 'search', 'entgeltatlas', 'portal', 'ai', 'human'];

/** Stores each valid fact as a suggestion and returns the rows; invalid ones are left out. */
export function addFacts(store, companyId, facts) {
  return store.tx(() => facts.flatMap((f) => {
    const text = typeof f?.text === 'string' ? f.text.trim().slice(0, 2000) : '';
    if (!text || !TOPICS.includes(f.topic) || !CONFIDENCE.includes(f.confidence) || !KINDS.includes(f.source_kind)) return [];
    return [store.insert('recherche_facts', {
      company_id: companyId, topic: f.topic, text, data: f.data == null ? null : JSON.stringify(f.data),
      source_url: f.source_url ?? null, source_name: f.source_name ?? null, source_kind: f.source_kind,
      fetched_at: f.fetched_at ?? new Date().toISOString(), confidence: f.confidence, status: 'suggested',
      application_id: f.application_id ?? null,
    })];
  }));
}
