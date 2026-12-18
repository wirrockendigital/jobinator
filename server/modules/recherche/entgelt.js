// Median pay from the Arbeitsagentur: BERUFENET finds the occupation (KldB 2010) for a job title, Entgeltatlas has the pay.
// APIs: github.com/bundesAPI/berufenet-api and entgeltatlas-api. The keys are the public client IDs from that documentation.
const HOST = 'rest.arbeitsagentur.de';
const BERUFENET = { url: `https://${HOST}/infosysbub/bnet/pc/v1/berufe`, key: 'infosysbub-berufenet' };
const ATLAS = { url: `https://${HOST}/infosysbub/entgeltatlas/pc/v1/entgelte`, key: 'infosysbub-ega' };
// Entgeltatlas region ids. shortcut: states and the big cities the atlas lists, any other place counts as Germany.
const REGIONS = [[1, 'Deutschland', ''], [11, 'Baden-Württemberg', 'baden-württemberg'], [12, 'Bayern', 'bayern'], [14, 'Berlin', 'berlin'],
  [15, 'Brandenburg', 'brandenburg'], [7, 'Bremen', 'bremen'], [5, 'Hamburg', 'hamburg'], [9, 'Hessen', 'hessen'],
  [16, 'Mecklenburg-Vorpommern', 'mecklenburg'], [6, 'Niedersachsen', 'niedersachsen'], [8, 'Nordrhein-Westfalen', 'nordrhein|nrw'],
  [10, 'Rheinland-Pfalz', 'rheinland-pfalz'], [13, 'Saarland', 'saarland'], [17, 'Sachsen', 'sachsen(?!-anhalt)'],
  [18, 'Sachsen-Anhalt', 'sachsen-anhalt'], [4, 'Schleswig-Holstein', 'schleswig'], [19, 'Thüringen', 'thüringen'],
  [22, 'Dortmund', 'dortmund'], [20, 'Dresden', 'dresden'], [21, 'Düsseldorf', 'düsseldorf'], [23, 'Essen', '(?<![a-zäöü])essen'],
  [24, 'Frankfurt am Main', 'frankfurt(?!.*oder)'], [26, 'Hannover', 'hannover'], [27, 'Köln', 'köln'], [28, 'Leipzig', 'leipzig'],
  [29, 'München', 'münchen'], [25, 'Nürnberg', 'nürnberg'], [30, 'Stuttgart', 'stuttgart']];

// cities first: "Köln, NRW" is Köln
const region = (place = '') => {
  const p = place.toLowerCase().replace(/ae/g, 'ä').replace(/oe/g, 'ö').replace(/ue/g, 'ü').replace(/\bcologne\b/g, 'köln').replace(/\bmunich\b/g, 'münchen').replace(/sachsen[\s-]+anhalt/g, 'sachsen-anhalt');
  return [...REGIONS.slice(17), ...REGIONS.slice(1, 17)].find(([, , re]) => new RegExp(re, 'i').test(p)) ?? REGIONS[0];
};

async function getJson(fetch, { url, key }, path) {
  const res = await fetch(url + path, { headers: { 'x-api-key': key } /* BERUFENET answers 406 to accept: application/json */, checkUrl: (u) => { if (new URL(u).host !== HOST) throw new Error('host'); } });
  if (res.status !== 200) throw new Error(`HTTP ${res.status}`);
  return JSON.parse(res.text());
}

/** @returns {Promise<{ median: number, q1: number, q3: number, region: string, kldb: string } | null>} null when anything is missing. */
export async function entgelt(fetch, title, place) {
  try {
    const words = title.replace(/\(.*?\)|\b[mwfd](?:\s*\/\s*[mwfd])+\b/gi, ' ').replace(/\s+/g, ' ').trim().slice(0, 80);
    if (!words) return null;
    const hit = (await getJson(fetch, BERUFENET, `?suchwoerter=${encodeURIComponent(words)}&page=0`))._embedded?.berufSucheList?.[0];
    if (!hit) return null;
    const detail = [].concat(await getJson(fetch, BERUFENET, `/${hit.id}`))[0]; // the detail route answers with a list
    const kldb = /\d{5}/.exec(detail?.kldb2010)?.[0];
    if (!kldb) return null;
    const [id, name] = region(place);
    // Without a performance level the atlas lists several; the best staffed row is the one for the whole occupation.
    const rows = (await getJson(fetch, ATLAS, `/${kldb}?r=${id}&g=1&a=1&b=1`)).filter((r) => r.region?.id === id && r.entgelt > 0 && r.entgeltQ25 > 0 && r.entgeltQ75 > 0); // -1 or missing: no figure
    const row = rows.sort((a, b) => (b.besetzung ?? 0) - (a.besetzung ?? 0))[0];
    return row && { median: row.entgelt, q1: row.entgeltQ25, q3: row.entgeltQ75, region: name, kldb };
  } catch { return null; }
}
