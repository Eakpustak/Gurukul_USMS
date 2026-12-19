/**
 * pnpm manual:build [--html-only]
 *
 * Builds the user manual for schools (docs/user-manual) into one self-contained HTML file and a
 * PDF: docs/user-manual/dist/EakPustak-Gurukul-User-Manual.html and, committed so it can be sent
 * from the repo, docs/user-manual/EakPustak-Gurukul-User-Manual.pdf. Chapters are the
 * Markdown files in docs/user-manual/chapters, in file-name order; screenshots come from
 * docs/user-manual/images (made by `pnpm manual:shots`; chapters link them as `../images/x.png`
 * so they also show on GitHub) and are embedded, so the HTML can be sent
 * on its own. A screenshot not taken yet shows as a labelled box. The PDF is printed by headless
 * Chrome (CHROME_PATH, else google-chrome / chromium on the PATH). No extra dependencies.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, extname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const dir = join(root, 'docs/user-manual');
const out = join(dir, 'dist');
const NAME = 'EakPustak-Gurukul-User-Manual';
const htmlOnly = process.argv.includes('--html-only');

// ---------- Markdown (the small subset the manual uses) ----------

const esc = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function inline(s: string): string {
  return esc(s)
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/\*([^*]+)\*/g, '<em>$1</em>')
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, '<a href="$2">$1</a>');
}

const slug = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

const missing: string[] = [];
function image(alt: string, src: string): string {
  // Relative to the chapter, as GitHub reads it.
  const file = join(dir, 'chapters', src);
  if (!existsSync(file)) {
    missing.push(src);
    return `<figure class="shot missing"><div>Screenshot to come: ${esc(src)}</div><figcaption>${inline(alt)}</figcaption></figure>`;
  }
  const mime = extname(file) === '.png' ? 'image/png' : 'image/jpeg';
  const data = readFileSync(file).toString('base64');
  const phone = /parent-/.test(src) ? ' phone' : '';
  return `<figure class="shot${phone}"><img src="data:${mime};base64,${data}" alt="${esc(alt)}"><figcaption>${inline(alt)}</figcaption></figure>`;
}

interface Heading {
  level: 1 | 2;
  text: string;
  id: string;
}

function markdown(src: string, chapter: number, toc: Heading[]): string {
  const lines = src.replace(/\r/g, '').split('\n');
  const html: string[] = [];
  let i = 0;
  const para: string[] = [];
  const flush = () => {
    if (para.length) html.push(`<p>${inline(para.join(' '))}</p>`);
    para.length = 0;
  };
  while (i < lines.length) {
    const line = lines[i]!;
    const h = /^(#{1,3}) (.*)$/.exec(line);
    const img = /^!\[([^\]]*)\]\(([^)]+)\)\s*$/.exec(line);
    if (!line.trim()) {
      flush();
      i++;
    } else if (h) {
      flush();
      const level = h[1]!.length;
      const text = h[2]!;
      const id = `c${chapter}-${slug(text)}`;
      if (level === 1) {
        toc.push({ level: 1, text, id });
        html.push(
          `<header class="chapter-head" id="${id}"><span class="num">Chapter ${chapter}</span><h1>${inline(text)}</h1></header>`,
        );
      } else {
        if (level === 2) toc.push({ level: 2, text, id });
        html.push(`<h${level} id="${id}">${inline(text)}</h${level}>`);
      }
      i++;
    } else if (img) {
      flush();
      html.push(image(img[1]!, img[2]!));
      i++;
    } else if (line.startsWith('|')) {
      flush();
      const rows: string[][] = [];
      while (i < lines.length && lines[i]!.startsWith('|')) {
        const cells = lines[i]!.trim()
          .slice(1, -1)
          .split('|')
          .map((c) => c.trim());
        if (!cells.every((c) => /^:?-+:?$/.test(c))) rows.push(cells);
        i++;
      }
      const [head, ...body] = rows;
      html.push(
        `<table><thead><tr>${head!.map((c) => `<th>${inline(c)}</th>`).join('')}</tr></thead><tbody>${body
          .map((r) => `<tr>${r.map((c) => `<td>${inline(c)}</td>`).join('')}</tr>`)
          .join('')}</tbody></table>`,
      );
    } else if (line.startsWith('> ')) {
      flush();
      const quote: string[] = [];
      while (i < lines.length && lines[i]!.startsWith('> ')) quote.push(lines[i++]!.slice(2));
      const text = quote.join(' ');
      const kind = /^\*\*Tip:\*\*/.test(text) ? 'tip' : 'note';
      html.push(`<aside class="callout ${kind}">${inline(text)}</aside>`);
    } else if (/^(- |\d+\. )/.test(line)) {
      flush();
      const ordered = /^\d+\. /.test(line);
      const items: string[] = [];
      while (i < lines.length && /^(- |\d+\. )/.test(lines[i]!)) {
        items.push(lines[i]!.replace(/^(- |\d+\. )/, ''));
        i++;
        // A wrapped item continues on indented lines.
        while (i < lines.length && /^ {2,}\S/.test(lines[i]!))
          items[items.length - 1] += ` ${lines[i++]!.trim()}`;
      }
      const tag = ordered ? 'ol' : 'ul';
      html.push(`<${tag}>${items.map((x) => `<li>${inline(x)}</li>`).join('')}</${tag}>`);
    } else {
      para.push(line.trim());
      i++;
    }
  }
  flush();
  return html.join('\n');
}

// ---------- The document ----------

const chapters = readdirSync(join(dir, 'chapters'))
  .filter((f) => f.endsWith('.md'))
  .sort();
const toc: Heading[] = [];
const body = chapters
  .map(
    (f, n) =>
      `<section class="chapter">${markdown(readFileSync(join(dir, 'chapters', f), 'utf8'), n + 1, toc)}</section>`,
  )
  .join('\n');

const fontFile = join(
  root,
  'node_modules/@fontsource-variable/geist/files/geist-latin-wght-normal.woff2',
);
const pnpmFont = readdirSync(join(root, 'node_modules/.pnpm'))
  .filter((d) => d.startsWith('@fontsource-variable+geist@'))
  .map((d) =>
    join(
      root,
      'node_modules/.pnpm',
      d,
      'node_modules/@fontsource-variable/geist/files/geist-latin-wght-normal.woff2',
    ),
  )
  .find((p) => existsSync(p));
const font = [fontFile, pnpmFont].find((p) => p && existsSync(p));
const fontFace = font
  ? `@font-face{font-family:Geist;src:url(data:font/woff2;base64,${readFileSync(font).toString('base64')}) format('woff2');font-weight:100 900;}`
  : '';
const logo = `<img alt="" src="data:image/png;base64,${readFileSync(join(root, 'apps/web/public/icon-512.png')).toString('base64')}">`;
const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as { version?: string };
const edition = new Date().toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });

const css = `
${fontFace}
@page { size: A4; margin: 18mm 16mm 20mm; }
@page :first { margin: 0; }
:root { --brand:#0068D6; --ink:#111; --muted:#5c5c5c; --rule:#e4e4e7; --soft:#f4f7fb; }
* { box-sizing: border-box; }
html { font-size: 10.5pt; }
body { margin: 0; font-family: Geist, system-ui, sans-serif; color: var(--ink); line-height: 1.55; }
a { color: var(--brand); text-decoration: none; }
h1, h2, h3 { letter-spacing: -0.02em; line-height: 1.2; break-after: avoid; }
h2 { font-size: 1.45rem; margin: 1.8rem 0 0.5rem; padding-top: 0.6rem; border-top: 1px solid var(--rule); }
h3 { font-size: 1.1rem; margin: 1.2rem 0 0.4rem; }
p, li { orphans: 3; widows: 3; }
ul, ol { padding-left: 1.3rem; }
li { margin: 0.2rem 0; }
code { font-family: ui-monospace, monospace; font-size: 0.9em; background: var(--soft); padding: 0 3px; border-radius: 3px; }
table { width: 100%; border-collapse: collapse; margin: 0.8rem 0; font-size: 0.95rem; break-inside: avoid; }
th { text-align: left; background: var(--soft); font-weight: 600; }
th, td { border-bottom: 1px solid var(--rule); padding: 6px 8px; vertical-align: top; }
.callout { margin: 1rem 0; padding: 0.7rem 0.9rem; border-radius: 8px; border-left: 4px solid var(--brand); background: var(--soft); break-inside: avoid; }
.callout.tip { border-left-color: #0a7d3e; background: #eff8f2; }
.shot { margin: 1rem 0 1.2rem; break-inside: avoid; text-align: center; }
.shot img { max-width: 100%; max-height: 120mm; border: 1px solid var(--rule); border-radius: 8px; box-shadow: 0 6px 18px rgba(0,0,0,.08); }
.shot.phone img { max-height: 135mm; border-radius: 18px; }
.shot figcaption { margin-top: 0.4rem; color: var(--muted); font-size: 0.9rem; }
.shot.missing div { border: 1.5px dashed #c4c4c8; border-radius: 8px; padding: 2.2rem 1rem; color: var(--muted); background: #fafafa; }
.chapter { break-before: page; }
.chapter-head { margin-bottom: 1.2rem; padding-bottom: 0.8rem; border-bottom: 3px solid var(--brand); }
.chapter-head .num { color: var(--brand); font-weight: 600; font-size: 0.95rem; text-transform: none; }
.chapter-head h1 { font-size: 2.2rem; margin: 0.2rem 0 0; letter-spacing: -0.03em; }
.cover { height: 297mm; padding: 34mm 22mm 24mm; display: flex; flex-direction: column; justify-content: space-between;
  background: radial-gradient(120% 70% at 100% 0%, #e7f0fd 0%, #fff 60%); }
.cover .mark img { display: block; width: 42mm; height: 42mm; }
.cover h1 { font-size: 3.1rem; margin: 10mm 0 4mm; letter-spacing: -0.04em; }
.cover .sub { font-size: 1.35rem; color: var(--muted); max-width: 140mm; }
.cover .meta { color: var(--muted); font-size: 0.95rem; border-top: 1px solid var(--rule); padding-top: 5mm; }
.toc { break-before: page; }
.toc h1 { font-size: 2rem; letter-spacing: -0.03em; }
.toc ol { list-style: none; padding: 0; }
.toc li.l1 { font-weight: 600; margin-top: 0.7rem; }
.toc li.l2 { padding-left: 1.2rem; color: var(--muted); }
@media screen { body { max-width: 860px; margin: 0 auto; padding: 0 24px 80px; } .cover { height: auto; min-height: 90vh; border-radius: 0 0 16px 16px; } }
`;

let chap = 0;
const tocHtml = toc
  .map((h) =>
    h.level === 1
      ? `<li class="l1"><a href="#${h.id}">${++chap}. ${inline(h.text)}</a></li>`
      : `<li class="l2"><a href="#${h.id}">${inline(h.text)}</a></li>`,
  )
  .join('');

const html = `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>EakPustak Gurukul · User manual</title><style>${css}</style></head>
<body>
<section class="cover">
  <div><div class="mark">${logo}</div>
  <h1>EakPustak Gurukul</h1>
  <p class="sub">User manual for schools: setting up, students and staff, attendance, notices, the parent app, fees, exams and report cards.</p></div>
  <p class="meta">Edition ${esc(edition)}${pkg.version ? ` · app ${esc(pkg.version)}` : ''} · EakPustak</p>
</section>
<nav class="toc"><h1>Contents</h1><ol>${tocHtml}</ol></nav>
${body}
</body></html>`;

mkdirSync(out, { recursive: true });
const htmlPath = join(out, `${NAME}.html`);
writeFileSync(htmlPath, html);
console.log(`  + ${htmlPath.slice(root.length + 1)} (${chapters.length} chapters)`);
if (missing.length)
  console.log(
    `  ! ${missing.length} screenshot(s) not taken yet (run pnpm manual:shots): ${missing.join(', ')}`,
  );

if (!htmlOnly) {
  const chrome =
    process.env.CHROME_PATH ??
    ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser'].find((c) => {
      try {
        execFileSync('which', [c], { stdio: 'ignore' });
        return true;
      } catch {
        return false;
      }
    });
  if (!chrome) {
    console.error('✗ No Chrome found for the PDF (set CHROME_PATH). The HTML is built.');
    process.exit(1);
  }
  const pdfPath = join(dir, `${NAME}.pdf`);
  execFileSync(
    chrome,
    [
      '--headless=new',
      '--disable-gpu',
      '--no-pdf-header-footer',
      `--print-to-pdf=${pdfPath}`,
      pathToFileURL(htmlPath).href,
    ],
    { stdio: 'ignore' },
  );
  console.log(`  + ${pdfPath.slice(root.length + 1)}`);
}
