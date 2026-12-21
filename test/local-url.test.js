import { test } from 'node:test';
import assert from 'node:assert/strict';
import { local } from '../server/local-url.js';

test('the built-in browser refuses this computer, the home network and Tailscale, written any way', () => {
  const refused = ['http://localhost/', 'http://LOCALHOST:8744/', 'http://localhost./', 'http://localhost../', 'http://x.localhost/',
    'http://drucker.local/', 'http://drucker.local./', 'http://nas.beispiel.ts.net/', 'http://nas.beispiel.ts.net./', 'http://nas/', 'http://nas./',
    'http://router.lan/', 'http://dienst.internal/', 'http://home.arpa/', 'http://nas.home.arpa/', 'http://pc.localdomain/', 'http://fritz.box/', 'http://repeater.fritz.box./',
    'http://0.0.0.0/', 'http://10.1.2.3/', 'http://127.0.0.1/', 'http://2130706433/', 'http://0x7f.1/', 'http://169.254.169.254/', 'http://192.168.178.1/',
    'http://100.64.0.1/', 'http://100.127.255.255/', 'http://172.16.0.1/', 'http://172.31.255.255/',
    'http://[::1]/', 'http://[::]/', 'http://[fc00::1]/', 'http://[fd12:3456::1]/', 'http://[fe80::1]/', 'http://[febf::1]/', 'http://[::ffff:127.0.0.1]/', 'ws://localhost/', 'kein url'];
  for (const url of refused) assert.equal(local(url), true, url);
  const allowed = ['https://example.com/', 'https://example.com./', 'https://jobs.example.org/stelle?id=1', 'http://8.8.8.8/', 'http://1.1.1.1/',
    'http://100.63.255.255/', 'http://100.128.0.1/', 'http://172.15.0.1/', 'http://172.32.0.1/', 'http://192.169.0.1/', 'http://11.0.0.1/',
    'http://[2001:4860:4860::8888]/', 'https://local.example.com/', 'https://example.local.example.com/'];
  for (const url of allowed) assert.equal(local(url), false, url);
});
