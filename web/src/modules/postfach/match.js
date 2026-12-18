// Which application does an unassigned mail probably belong to? Sender address or domain first, company name in the subject second.
const FREEMAIL = /^(gmail|googlemail|gmx|web|t-online|outlook|hotmail|yahoo|icloud|posteo|mailbox)\./;
const host = (url) => { try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return ''; } };
const address = (from) => (String(from ?? '').match(/[^\s<>"]+@[^\s<>"]+/)?.[0] ?? '').toLowerCase();

export function likely(mail, applications, contacts, companies) {
  const from = address(mail.from);
  const domain = from.split('@')[1] ?? '';
  const sender = (companyId) => !!from && (contacts.some((c) => c.company_id === companyId && c.email
    && (address(c.email) === from || (!FREEMAIL.test(domain) && address(c.email).split('@')[1] === domain)))
    || host(companies.find((c) => c.id === companyId)?.website) === domain);
  const subject = (mail.subject ?? '').toLowerCase();
  const named = (a) => {
    const name = (a.company_name ?? '').toLowerCase().replace(/\s+(gmbh|ag|kg|se|eg|ug|mbh|co\.? kg)$/, '').trim();
    return name.length > 3 && subject.includes(name);
  };
  // open applications first
  const open = [...applications].sort((a, b) => ['accepted', 'rejected', 'discarded'].includes(a.status) - ['accepted', 'rejected', 'discarded'].includes(b.status));
  return open.find((a) => sender(a.company_id)) ?? open.find(named);
}
