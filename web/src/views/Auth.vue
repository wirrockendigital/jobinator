<script setup>
// Sign in (password, then code: both go to the server together) and the first start (account, then two-factor).
import { computed, nextTick, reactive, ref } from 'vue';
import { api, session } from '../api.js';
import { lang, t } from '../i18n.js';

const form = reactive({ setup: '', password: '', password2: '', code: '' });
const show = ref(false);
const step = ref('password'); // sign in: 'password' | 'code'
const enrollment = ref(null); // first start, step 2
const errs = reactive({});
const locked = ref(false);
const busy = ref(false);

const first = computed(() => session.status.setup_required);
const min = computed(() => session.status.min_password ?? 10);
const fmt = (key, n) => t(key).replace('{n}', n);
const summary = computed(() => Object.entries(errs).filter(([, text]) => text));

function reset(next = {}) {
  for (const key of Object.keys(errs)) delete errs[key];
  Object.assign(errs, next);
  locked.value = false;
}
const focus = (id) => nextTick(() => document.getElementById(id)?.focus());
const jump = (id) => document.getElementById(id)?.focus();
const validCode = (value) => /^\d{6}$/.test(value.trim());

async function guarded(work) {
  busy.value = true;
  try { await work(); } finally { busy.value = false; }
}

function toCode() {
  reset(form.password ? {} : { password: t('au_needPassword') });
  if (errs.password) return focus('au-password');
  step.value = 'code';
  focus('au-code');
}

// the password is only checked together with the code, so nobody can test passwords alone
const login = () => guarded(async () => {
  reset(validCode(form.code) ? {} : { code: t('au_needCode') });
  if (errs.code) return focus('au-code');
  try {
    await api('/auth/login', { method: 'POST', body: { password: form.password, totp: form.code.trim() } });
    session.status = await api('/auth/status');
  } catch (e) {
    reset(e.status === 401 ? { password: t('au_bad') } : e.status === 429 ? {} : { password: e.text });
    locked.value = e.status === 429;
    form.password = form.code = '';
    step.value = 'password';
    focus('au-password');
  }
});

const createAccount = () => guarded(async () => {
  reset({
    ...(form.setup.trim() ? {} : { setup: t('au_needSetup') }),
    ...(form.password.length >= min.value ? {} : { password: fmt('au_pwShort', min.value) }),
    ...(form.password2 === form.password ? {} : { password2: t('au_pwDiff') }),
  });
  const firstKey = Object.keys(errs)[0];
  if (firstKey) return focus(`au-${firstKey}`);
  try {
    enrollment.value = await api('/auth/setup', { method: 'POST', body: { code: form.setup.trim(), password: form.password } });
    focus('au-code');
  } catch (e) {
    reset(e.status === 401 ? { setup: t('au_wrongSetup') } : e.status === 429 ? {} : { setup: e.text });
    locked.value = e.status === 429;
    if (Object.keys(errs).length) focus('au-setup');
  }
});

const confirmSetup = () => guarded(async () => {
  reset(validCode(form.code) ? {} : { code: t('au_needCode') });
  if (errs.code) return focus('au-code');
  try {
    await api('/auth/setup/confirm', { method: 'POST', body: { code: form.setup.trim(), totp: form.code.trim() } });
    await api('/settings', { method: 'PATCH', body: { language: lang.value } }).catch(() => {}); // the chosen language is kept for next time
    session.status = await api('/auth/status');
  } catch (e) {
    reset(e.status === 401 ? { code: t('au_codeWrong') } : e.status === 429 ? {} : { code: e.text });
    locked.value = e.status === 429;
    form.code = '';
    focus('au-code');
  }
});

const submit = () => (first.value ? (enrollment.value ? confirmSetup() : createAccount()) : step.value === 'code' ? login() : toCode());
const back = () => { reset(); form.code = ''; step.value = 'password'; focus('au-password'); };
</script>

<template>
  <main class="au">
    <div class="card au-card">
      <div class="au-brand"><div class="au-logo" aria-hidden="true">j3</div><b>Jobinator</b></div>

      <template v-if="first && !enrollment">
        <p class="mut au-step">{{ fmt('au_step', 1) }}</p>
        <h1>{{ t('au_welcome') }}</h1>
        <p class="au-lead">{{ t('au_welcomeLead') }}</p>
      </template>
      <template v-else-if="first">
        <p class="mut au-step">{{ fmt('au_step', 2) }}</p>
        <h1>{{ t('au_2faTitle') }}</h1>
        <p class="au-lead">{{ t('au_2faLead') }}</p>
      </template>
      <template v-else-if="step === 'password'">
        <h1>{{ t('au_signIn') }}</h1>
        <p class="au-lead">{{ t('au_hello') }}</p>
      </template>
      <template v-else>
        <h1>{{ t('au_codeTitle') }}</h1>
        <p class="au-lead">{{ t('au_codeLead') }}</p>
      </template>

      <div v-if="locked" class="au-lock" role="alert"><b>{{ t('au_lock') }}</b><p>{{ t('au_lockWhy') }}</p></div>
      <div v-else-if="summary.length > 1 || (summary.length && step === 'password' && !first)" class="au-sum" role="alert">
        <h2>{{ t('au_fix') }}</h2>
        <ul><li v-for="[id, text] in summary" :key="id"><a href="#" @click.prevent="jump(`au-${id}`)">{{ text }}</a></li></ul>
      </div>

      <form novalidate @submit.prevent="submit">
        <!-- first start, step 1 -->
        <template v-if="first && !enrollment">
          <div class="au-field">
            <label for="au-setup">{{ t('au_setupCode') }}</label>
            <div id="au-setup-h" class="au-hint">{{ t('au_setupHint') }}</div>
            <input id="au-setup" v-model="form.setup" class="au-in" :class="{ bad: errs.setup }" autocomplete="off" aria-describedby="au-setup-h au-setup-e" :aria-invalid="Boolean(errs.setup)" />
            <div v-if="errs.setup" id="au-setup-e" class="au-err">{{ errs.setup }}</div>
          </div>
          <details class="au-adv"><summary>{{ t('au_adv') }}</summary><p class="mut">{{ t('au_advText') }}</p></details>
          <div class="au-field">
            <label for="au-password">{{ t('au_password') }}</label>
            <div id="au-password-h" class="au-hint">{{ fmt('au_pwHint', min) }}</div>
            <div class="au-pw">
              <input id="au-password" v-model="form.password" class="au-in" :class="{ bad: errs.password }" :type="show ? 'text' : 'password'" autocomplete="new-password" aria-describedby="au-password-h au-password-e" :aria-invalid="Boolean(errs.password)" />
              <button type="button" :aria-pressed="show" @click="show = !show">{{ show ? t('au_hide') : t('au_show') }}</button>
            </div>
            <div v-if="errs.password" id="au-password-e" class="au-err">{{ errs.password }}</div>
          </div>
          <div class="au-field">
            <label for="au-password2">{{ t('au_pw2') }}</label>
            <div class="au-pw">
              <input id="au-password2" v-model="form.password2" class="au-in" :class="{ bad: errs.password2 }" :type="show ? 'text' : 'password'" autocomplete="new-password" aria-describedby="au-password2-e" :aria-invalid="Boolean(errs.password2)" />
            </div>
            <div v-if="errs.password2" id="au-password2-e" class="au-err">{{ errs.password2 }}</div>
          </div>
          <div class="au-field" role="group" aria-labelledby="au-lang">
            <span id="au-lang" class="au-label">{{ t('au_language') }}</span>
            <div class="au-seg">
              <button v-for="[k, l] in [['de', 'Deutsch'], ['en', 'English']]" :key="k" type="button" :class="{ on: lang === k }" :aria-pressed="lang === k" @click="lang = k">{{ l }}</button>
            </div>
          </div>
          <button class="p au-main" :disabled="busy">{{ t('au_create') }}</button>
        </template>

        <!-- first start, step 2 -->
        <template v-else-if="first">
          <img class="au-qr" :src="enrollment.qr" width="176" height="176" :alt="t('au_qrAlt')" />
          <details class="au-adv"><summary>{{ t('au_cantScan') }}</summary><p class="mut">{{ t('au_typeKey') }}</p><p><code>{{ enrollment.secret.replace(/(.{4})/g, '$1 ').trim() }}</code></p></details>
          <div class="au-field">
            <label for="au-code">{{ t('au_code') }}</label>
            <div id="au-code-h" class="au-hint">{{ t('au_codeHint') }}</div>
            <input id="au-code" v-model="form.code" class="au-in au-code" :class="{ bad: errs.code }" inputmode="numeric" maxlength="6" autocomplete="one-time-code" aria-describedby="au-code-h au-code-e" :aria-invalid="Boolean(errs.code)" />
            <div v-if="errs.code" id="au-code-e" class="au-err">{{ errs.code }}</div>
          </div>
          <button class="p au-main" :disabled="busy">{{ t('au_start') }}</button>
        </template>

        <!-- sign in, step 1 -->
        <template v-else-if="step === 'password'">
          <div class="au-field">
            <label for="au-password">{{ t('au_password') }}</label>
            <div class="au-pw">
              <input id="au-password" v-model="form.password" class="au-in" :class="{ bad: errs.password }" :type="show ? 'text' : 'password'" autocomplete="current-password" autofocus aria-describedby="au-password-e" :aria-invalid="Boolean(errs.password)" />
              <button type="button" :aria-pressed="show" @click="show = !show">{{ show ? t('au_hide') : t('au_show') }}</button>
            </div>
            <div v-if="errs.password" id="au-password-e" class="au-err">{{ errs.password }}</div>
          </div>
          <button class="p au-main" :disabled="busy">{{ t('au_next') }}</button>
        </template>

        <!-- sign in, step 2 -->
        <template v-else>
          <div class="au-field">
            <label for="au-code">{{ t('au_code') }}</label>
            <input id="au-code" v-model="form.code" class="au-in au-code" :class="{ bad: errs.code }" inputmode="numeric" maxlength="6" autocomplete="one-time-code" aria-describedby="au-code-e" :aria-invalid="Boolean(errs.code)" />
            <div v-if="errs.code" id="au-code-e" class="au-err">{{ errs.code }}</div>
          </div>
          <button class="p au-main" :disabled="busy">{{ t('au_confirm') }}</button>
          <p class="au-sub"><a href="#" @click.prevent="back">{{ t('au_back') }}</a></p>
        </template>
      </form>
    </div>
  </main>
</template>

<style scoped>
.au { display: flex; justify-content: center; align-items: flex-start; padding: 72px 16px 40px; }
.au-card { flex: none; width: min(440px, 100%); padding: 28px; }
.au-brand { display: flex; align-items: center; gap: 12px; margin-bottom: 20px; }
.au-logo { width: 36px; height: 36px; border-radius: 10px; background: var(--acc); color: #fff; font-weight: 800; display: grid; place-items: center; }
@media (prefers-color-scheme: dark) { .au-logo { color: #141416; } }
.au-brand b { font-size: 20px; }
h1 { font-size: 22px; line-height: 1.3; margin: 0 0 6px; }
.au-step { font-size: 12.5px; margin: 0 0 4px; }
.au-lead { color: var(--mut); margin: 0 0 20px; }
.au-field { margin-bottom: 16px; }
.au-field > label, .au-label { display: block; font-size: 13px; font-weight: 600; margin-bottom: 4px; }
.au-hint { color: var(--mut); font-size: 12.5px; margin-bottom: 6px; }
.au-in { display: block; width: 100%; height: 38px; background: var(--bg); border: 1px solid var(--line2); border-radius: 8px; padding: 8px 12px; }
.au-in.bad { border-color: var(--err); border-width: 2px; padding: 7px 11px; }
.au-in:focus-visible, .au-card button:focus-visible { outline: 2px solid var(--acc); outline-offset: 2px; }
.au-code { font-size: 32px; letter-spacing: .35em; font-variant-numeric: tabular-nums; text-align: center; height: 60px; max-width: 280px; padding: 8px 12px 8px calc(12px + .35em); }
.au-err { color: var(--err); font-size: 13px; font-weight: 600; margin-top: 4px; }
.au-pw { position: relative; }
.au-pw .au-in { padding-right: 92px; }
.au-pw button { position: absolute; right: 4px; top: 4px; height: 30px; min-height: 0; border: 0; background: none; font-size: 13px; font-weight: 600; text-decoration: underline; text-underline-offset: 3px; }
.au-seg { display: flex; gap: 4px; flex-wrap: wrap; }
.au-seg button { border-color: var(--line2); background: var(--bg); padding: 6px 14px; }
.au-seg button.on { border: 2px solid var(--fg); padding: 5px 13px; font-weight: 700; background: var(--soft); }
.au-adv { margin: 0 0 16px; }
.au-adv summary { cursor: pointer; color: var(--mut); font-weight: 600; padding: 4px 0; }
.au-adv code { display: inline-block; max-width: 100%; overflow-wrap: anywhere; font: 600 15px ui-monospace, Menlo, monospace; letter-spacing: .05em; background: var(--soft); border: 1px solid var(--line); border-radius: 6px; padding: 4px 8px; }
.au-qr { display: block; margin: 0 0 16px; background: #fff; border: 1px solid var(--line2); border-radius: 8px; }
.au-main { width: 100%; height: 44px; font-size: 15px; font-weight: 600; }
.au-sub { margin: 16px 0 0; }
.au-sub a { text-decoration: underline; text-decoration-color: var(--mut); text-underline-offset: 3px; font-weight: 600; }
.au-sum { border: 3px solid var(--err); border-radius: 8px; padding: 14px 16px; margin-bottom: 20px; }
.au-sum h2 { font-size: 16px; color: var(--err); margin: 0 0 4px; }
.au-sum ul { margin: 6px 0 0; padding: 0; list-style: none; }
.au-sum a { color: var(--err); font-weight: 600; text-decoration: underline; }
.au-lock { background: var(--warns); border: 1px solid var(--warn); color: var(--warn); border-radius: 10px; padding: 12px 14px; margin-bottom: 20px; }
.au-lock p { margin: 2px 0 0; }
@media (max-width: 700px) { .au { padding: 24px 16px; } .au-card { padding: 20px; } .au-main { min-height: 44px; } }
</style>
