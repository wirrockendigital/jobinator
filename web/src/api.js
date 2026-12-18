import { reactive } from 'vue';
import { errText } from './i18n.js';

export const session = reactive({ status: null });
export const ui = reactive({ newApplication: false, context: null });

export async function api(path, { method = 'GET', body, type } = {}) {
  const headers = body === undefined ? {} : { 'content-type': type ?? 'application/json' };
  const res = await fetch(`/api/v1${path}`, { method, headers, body: body === undefined || type ? body : JSON.stringify(body) })
    .catch(() => { throw Object.assign(new Error('network'), { status: 0, text: errText('network') }); });
  const data = res.status === 204 ? null : await res.json().catch(() => null);
  if (!res.ok) {
    // a session that ran out sends us back to the login page
    if (res.status === 401 && session.status?.authenticated && !path.startsWith('/auth/')) session.status.authenticated = false;
    // message: the server's code (callers compare it); text: what a person should read
    const code = data?.message ?? data?.error ?? res.statusText;
    throw Object.assign(new Error(code), { status: res.status, text: errText(code) });
  }
  // pages that derive their state from several endpoints reload on this
  if (method !== 'GET') dispatchEvent(new Event('api:changed'));
  return data;
}
