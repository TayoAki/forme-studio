import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { decodePDFRawStream, PDFArray, PDFDict, PDFDocument, PDFName, PDFRawStream } from 'pdf-lib';
import { checkPdfText, digitalPdf } from '../src/pdf.js';

test('Digital PDF preserves the bundled display font glyph programs intact', async (t) => {
  const fontNames = ['Cormorant Garamond', 'Explora', 'Pinyon Script'];
  const fontFiles = new Map(await Promise.all(['cormorant-garamond', 'explora', 'pinyon-script'].map(async (slug) => {
    const path = `/art/pdf/${slug}-400.ttf`;
    return [path, await readFile(new URL(`../public${path}`, import.meta.url))];
  })));
  t.mock.method(globalThis, 'fetch', async (path) => new Response(fontFiles.get(path)));
  const previousDocument = globalThis.document;
  globalThis.document = {
    fonts: { load: async () => [] },
    createElement: () => ({ getContext: () => ({ measureText: (text) => ({ width: text.length * 12, actualBoundingBoxAscent: 10 }) }) }),
  };
  t.after(() => { globalThis.document = previousDocument; });

  const design = { title: 'Display font export', width: 800, height: 440 };
  const page = { background: '#ffffff', elements: fontNames.map((font, index) => ({
    type: 'text', text: index ? 'Partner' : 'YOUR TRUSTED REAL ESTATE', font, size: 40, weight: 400,
    color: '#332211', x: 10, y: index * 95, w: 760, h: 80,
  })) };
  const exported = await digitalPdf(design, [page]);
  const pdf = await PDFDocument.load(await exported.arrayBuffer());
  const resources = pdf.getPage(0).node.Resources().lookup(PDFName.of('Font'), PDFDict);
  const programs = resources.entries().map(([, ref]) => {
    const type0 = pdf.context.lookup(ref, PDFDict);
    assert.ok(type0.lookup(PDFName.of('ToUnicode'), PDFRawStream));
    const descendants = type0.lookup(PDFName.of('DescendantFonts'), PDFArray);
    const descriptor = descendants.lookup(0, PDFDict).lookup(PDFName.of('FontDescriptor'), PDFDict);
    return Buffer.from(decodePDFRawStream(descriptor.lookup(PDFName.of('FontFile2'), PDFRawStream)).decode());
  });
  assert.equal(programs.length, fontFiles.size);
  for (const [path, source] of fontFiles) assert.ok(programs.some((program) => program.equals(source)), path);

  const print = await digitalPdf(design, [page], { bleedMm: 3, cropMarks: true });
  const printPdf = await PDFDocument.load(await print.arrayBuffer());
  const output = printPdf.getPage(0);
  const trim = output.getTrimBox();
  const bleed = output.getBleedBox();
  const media = output.getMediaBox();
  assert.deepEqual([trim.width, trim.height], [600, 330]);
  assert.ok(Math.abs(trim.x - bleed.x - 3 * 72 / 25.4) < 0.00001);
  assert.equal(bleed.x - media.x, 13);
  assert.equal(bleed.y - media.y, 13);
  assert.ok(output.node.Resources().lookup(PDFName.of('Font'), PDFDict).entries().length > 0);

  const fallback = [
    { ...page.elements[0], font: 'Georgia', text: 'Hello' },
    { ...page.elements[0], font: 'Georgia', text: '東京' },
    { ...page.elements[0], flipX: true, font: 'Georgia', text: 'Hello' },
  ];
  assert.deepEqual(await checkPdfText([{ elements: fallback }]), { raster: 2, substitutions: ['Georgia'] });
});
