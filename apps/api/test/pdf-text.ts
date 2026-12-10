import { inflateSync } from 'node:zlib';

/**
 * The text of a PDF made by pdfkit with its standard fonts, for tests: inflates each content
 * stream and joins the hex strings of every TJ run (kerning splits a word into pieces).
 */
export function pdfText(pdf: Buffer): string {
  const src = pdf.toString('latin1');
  const out: string[] = [];
  // Each stream is read by its /Length: compressed bytes may end in \r or \n themselves, so the
  // EOL before `endstream` can't be told apart from the data.
  const re = /\/Length (\d+)[^>]*>>\s*stream\r?\n/g;
  for (let m = re.exec(src); m; m = re.exec(src)) {
    const start = m.index + m[0].length;
    const raw = src.slice(start, start + Number(m[1]));
    let body: string;
    try {
      body = inflateSync(Buffer.from(raw, 'latin1')).toString('latin1');
    } catch {
      body = raw;
    }
    for (const run of body.matchAll(/\[([^\]]*)\]\s*TJ/g)) {
      const hex = [...run[1]!.matchAll(/<([0-9a-fA-F]*)>/g)].map((h) => h[1]).join('');
      out.push(Buffer.from(hex, 'hex').toString('latin1'));
    }
  }
  return out.join('\n');
}

/** Pages in a PDF. */
export const pdfPages = (pdf: Buffer) =>
  (pdf.toString('latin1').match(/\/Type \/Page\b/g) ?? []).length;
