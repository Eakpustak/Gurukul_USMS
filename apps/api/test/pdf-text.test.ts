import { deflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { pdfText } from './pdf-text.js';

/** A one-stream PDF body as pdfkit writes it. */
const pdfWith = (content: string) => {
  const data = deflateSync(Buffer.from(content, 'latin1'));
  return Buffer.concat([
    Buffer.from(
      `1 0 obj\n<<\n/Length ${data.length}\n/Filter /FlateDecode\n>>\nstream\n`,
      'latin1',
    ),
    data,
    Buffer.from('\nendstream\nendobj\n', 'latin1'),
  ]);
};

describe('pdfText (test helper)', () => {
  it('reads a stream whose compressed bytes end in \\r', () => {
    // Find a text whose deflated form ends with 0x0D (the old regex ate that byte).
    let content: string;
    for (let i = 0; ; i++) {
      content = `BT [<${Buffer.from(`Hema ${i}`).toString('hex')}>] TJ ET`;
      if (deflateSync(Buffer.from(content, 'latin1')).at(-1) === 0x0d) break;
    }
    expect(pdfText(pdfWith(content))).toMatch(/^Hema \d+$/);
  });
});
