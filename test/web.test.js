import test from 'node:test';
import assert from 'node:assert/strict';
import { errorText, fileSize } from '../web/src/errors.js';
import { likely } from '../web/src/modules/postfach/match.js';

test('error codes become everyday words, unknown ones say so', () => {
  assert.match(errorText('not a readable .xlsx file', 'de'), /keine lesbare Excel-Datei/);
  assert.equal(errorText('body/name must NOT have fewer than 1 characters', 'en'), 'Please check your inputs.');
  assert.equal(errorText('sourceBusy', 'de', { sourceBusy: ['Läuft schon.', 'Running.'] }), 'Läuft schon.');
  // a word of the interface is not an error text
  assert.equal(errorText('new', 'de', { new: ['Neu', 'New'] }), 'Das hat nicht geklappt (new)');
  assert.equal(errorText('constructor', 'en'), 'That did not work (constructor)');
});

test('file sizes in KB and German numbers', () => {
  assert.equal(fileSize(300, 'de-DE'), '1 KB');
  assert.equal(fileSize(51200, 'de-DE'), '50 KB');
  assert.equal(fileSize(1.5 * 1024 * 1024, 'de-DE'), '1,5 MB');
});

test('the likely application of an unassigned mail', () => {
  const companies = [{ id: 'c1', website: 'https://www.solar.example.org' }, { id: 'c2', website: null }, { id: 'c3' }];
  const contacts = [{ company_id: 'c2', email: 'kim@logistik.example.net' }, { company_id: 'c3', email: 'alex@gmail.com' }];
  const apps = [
    { id: 'a1', company_id: 'c1', company_name: 'Muster Solar GmbH', status: 'sent' },
    { id: 'a2', company_id: 'c2', company_name: 'Beispiel Logistik AG', status: 'sent' },
    { id: 'a3', company_id: 'c3', company_name: 'Demo Digital KG', status: 'sent' },
  ];
  const of = (from, subject = '') => likely({ from, subject }, apps, contacts, companies)?.id;
  assert.equal(of('"Personal" <jobs@solar.example.org>'), 'a1');
  assert.equal(of('max@logistik.example.net'), 'a2');
  assert.equal(of('someone@gmail.com'), undefined); // a free mail domain says nothing
  assert.equal(of('alex@gmail.com'), 'a3');
  assert.equal(of('portal@example.com', 'Ihre Bewerbung bei Demo Digital'), 'a3');
  assert.equal(of(null, 'Hallo'), undefined);
});
