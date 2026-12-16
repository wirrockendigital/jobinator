import { reactive } from 'vue';

export const session = reactive({ status: null });

export async function api(path, { method = 'GET', body, type } = {}) {
  const headers = body === undefined ? {} : { 'content-type': type ?? 'application/json' };
  const res = await fetch(`/api/v1${path}`, { method, headers, body: body === undefined || type ? body : JSON.stringify(body) });
  const data = res.status === 204 ? null : await res.json().catch(() => null);
  if (!res.ok) {
    // a session that ran out sends us back to the login page
    if (res.status === 401 && session.status?.authenticated && !path.startsWith('/auth/')) session.status.authenticated = false;
    throw Object.assign(new Error(data?.message ?? data?.error ?? res.statusText), { status: res.status });
  }
  return data;
}
