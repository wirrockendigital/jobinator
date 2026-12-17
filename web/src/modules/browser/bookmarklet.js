// Code of the "→ Jobinator" bookmark. It runs inside the job page in the person's own browser and loads nothing.
// It opens Jobinator, waits for that window to say it is ready and hands the page data over to this origin only.
export function bookmarklet(origin) {
  const code = `(()=>{let j=[],f=v=>{if(Array.isArray(v))v.forEach(f);else if(v&&typeof v=='object'){[].concat(v['@type']).some(t=>/(^|\\/)JobPosting$/.test(t))&&j.push(v);f(v['@graph'])}};`
    + `document.querySelectorAll('script[type="application/ld+json"]').forEach(s=>{try{f(JSON.parse(s.textContent))}catch{}});`
    + `let d={url:location.href,title:document.title,text:String(getSelection()).slice(0,20000),jobPostings:j},`
    + `w=open('${origin}/#/bookmark/?'+new URLSearchParams({u:d.url.slice(0,2000),t:d.title.slice(0,300)})),`
    + `l=e=>{e.source===w&&e.data==='jobinator-ready'&&w.postMessage(d,'${origin}')};`
    + `addEventListener('message',l);setTimeout(()=>removeEventListener('message',l),12e4)})()`;
  // the browser percent-decodes a javascript: address before running it
  return `javascript:${code.replace(/%/g, '%25').replace(/#/g, '%23')}`;
}
