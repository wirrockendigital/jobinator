// Code that runs inside a job page: collect its JobPosting data (JSON-LD) into `j`. Loads nothing.
const POSTINGS = `let j=[],f=v=>{if(Array.isArray(v))v.forEach(f);else if(v&&typeof v=='object'){[].concat(v['@type']).some(t=>/(^|\\/)JobPosting$/.test(t))&&j.push(v);f(v['@graph'])}};`
  + `document.querySelectorAll('script[type="application/ld+json"]').forEach(s=>{try{f(JSON.parse(s.textContent))}catch{}});`;

// The Mac app runs this in its embedded page after each navigation. What it returns is the page's data: text only, never HTML for Jobinator.
export const READ_PAGE = `(()=>{${POSTINGS}return{url:location.href,title:document.title,text:String(document.body?.innerText??'').slice(0,20000),jobPostings:j.slice(0,20)}})()`;

// Code of the "→ Jobinator" bookmark. It runs inside the job page in the person's own browser.
// It opens Jobinator, waits for that window to say it is ready and hands the page data over to this origin only.
export function bookmarklet(origin) {
  const code = `(()=>{${POSTINGS}`
    + `let d={url:location.href,title:document.title,text:String(getSelection()).slice(0,20000),jobPostings:j},`
    + `w=open('${origin}/#/bookmark/?'+new URLSearchParams({u:d.url.slice(0,2000),t:d.title.slice(0,300)})),`
    + `l=e=>{e.source===w&&e.data==='jobinator-ready'&&w.postMessage(d,'${origin}')};`
    + `addEventListener('message',l);setTimeout(()=>removeEventListener('message',l),12e4)})()`;
  // the browser percent-decodes a javascript: address before running it
  return `javascript:${code.replace(/%/g, '%25').replace(/#/g, '%23')}`;
}

// Marks the requirements on the page with the CSS Custom Highlight API, without changing the page's DOM.
// reqs: [{ quote, ok }]; an empty list removes the marks. Whitespace counts as one space, so a quote may span elements.
export const MARK_CSS = '::highlight(jobi-ok){background-color:#c6ecd3;color:#0b3d1f}::highlight(jobi-miss){background-color:#ffe08a;color:#3d2c00}';
export const markPage = (reqs) => `((r)=>{const H=CSS.highlights;H.delete('jobi-ok');H.delete('jobi-miss');if(!r.length)return 0;`
  + `let s='',m=[],w=document.createTreeWalker(document.body,NodeFilter.SHOW_TEXT),n;`
  + `while(n=w.nextNode())for(let i=0;i<n.data.length;i++){const c=/\\s/.test(n.data[i])?' ':n.data[i];if(c===' '&&(!s||s.endsWith(' ')))continue;s+=c;m.push([n,i])}`
  + `const g={ok:[],miss:[]};for(const q of r){const t=q.quote.replace(/\\s+/g,' ').trim(),k=t?s.indexOf(t):-1;if(k<0)continue;`
  + `const a=new Range(),e=m[k+t.length-1];a.setStart(m[k][0],m[k][1]);a.setEnd(e[0],e[1]+1);g[q.ok?'ok':'miss'].push(a)}`
  + `H.set('jobi-ok',new Highlight(...g.ok));H.set('jobi-miss',new Highlight(...g.miss));return g.ok.length+g.miss.length})(${JSON.stringify(reqs)})`;
