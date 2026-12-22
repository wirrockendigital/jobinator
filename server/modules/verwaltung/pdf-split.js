import { PDFDocument } from 'pdf-lib';
import { extractText, getDocumentProxy } from 'unpdf';
import { httpError } from '../../records.js';

const headings = [
  [/^(?:Lebenslauf|Curriculum Vitae)(?=\s|$|[:–-])/i, 'cv'],
  [/^(?:Arbeitszeugnis|Zwischenzeugnis)(?=\s|$|[:–-])/i, 'certificate_employment'],
  [/^(?:Zeugnis|Zertifikat|Certificate|Bescheinigung|Teilnahmebestätigung)(?=\s|$|[:–-])/i, 'certificate'],
  [/^(?:Referenz|Empfehlungsschreiben)(?=\s|$|[:–-])/i, 'reference'],
  [/^(?:Anschreiben|Bewerbung als)(?=\s|$|[:–-])/i, 'cover_letter'],
];
const closing = /(?:Mit freundlichen Grüßen|Wir wünschen (?:ihm|ihr)|Ort\s*,\s*Datum)/i;
const header = /^(?:(?:[\p{L} .-]+,\s*)?\d{1,2}\.\s*\d{1,2}\.\s*\d{2,4}|Datum\s*:|Aussteller\s*:|[\p{L}\d .&-]+\s(?:GmbH|AG|KG|e\.\s*V\.))(?=\s|$|[,.:])/iu;

export async function proposeSplit(buffer) {
  let pdf;
  try {
    pdf = await getDocumentProxy(new Uint8Array(buffer));
    const { text } = await extractText(pdf);
    const parts = [];
    for (let i = 0; i < text.length; i++) {
      const page = text[i].trim();
      const firstLine = page.split('\n')[0].trim();
      const match = headings.find(([pattern]) => pattern.test(firstLine));
      const afterClosing = i > 0 && closing.test(text[i - 1]) && header.test(firstLine);
      if (!parts.length || match || afterClosing) {
        parts.push({ from: i + 1, to: i + 1, kind: match?.[1] ?? 'other', title: match ? firstLine : null, confidence: match ? 'high' : 'low' });
      } else {
        parts.at(-1).to = i + 1;
        if (!page) parts.at(-1).confidence = 'low';
      }
    }
    return { pages: text.length, parts };
  } catch {
    throw httpError(400, 'unreadable PDF');
  } finally {
    if (pdf) await pdf.loadingTask.destroy();
  }
}

export async function splitPdf(buffer, ranges) {
  let source;
  try {
    source = await PDFDocument.load(buffer);
  } catch {
    throw httpError(400, 'unreadable PDF');
  }
  const count = source.getPageCount();
  if (!Array.isArray(ranges) || ranges.some((r) => !r || !Number.isInteger(r.from) || !Number.isInteger(r.to) || r.from < 1 || r.to > count || r.from > r.to)) {
    throw httpError(400, 'invalid page ranges');
  }
  const sorted = [...ranges].sort((a, b) => a.from - b.from);
  if (sorted.some((r, i) => i > 0 && r.from <= sorted[i - 1].to)) throw httpError(400, 'overlapping page ranges');
  const result = [];
  for (const { from, to } of ranges) {
    const part = await PDFDocument.create();
    const pages = await part.copyPages(source, Array.from({ length: to - from + 1 }, (_, i) => from - 1 + i));
    pages.forEach((page) => part.addPage(page));
    result.push(Buffer.from(await part.save()));
  }
  return result;
}
