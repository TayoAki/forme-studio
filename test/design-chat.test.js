import test from 'node:test';
import assert from 'node:assert/strict';
import { newDesign, imageMask } from '../src/design.js';
import { applyChatEdits, circledLayers, fillReferenceSlots, localDraft, localEdits, matchReferenceCopy, maxCopyLines,
  referenceArtworkAspect, referenceArtworkJobs, referenceLayout, referenceSlots, validDraft } from '../src/design-chat.js';

test('explicit format and exact copy survive AI output and missing copy is rejected', () => {
  const exactCopy = ['Café de l’été', '¥2,800', 'hello@example.test'];
  const text = { type: 'text', x: 25, y: 25, w: 900, h: 100, size: 48 };
  const raw = { width: 1080, height: 1080, background: '#ffffff', elements: [
    { ...text, text: 'Cafe', copyIndex: 0 }, { ...text, text: '2,900', copyIndex: 1 },
    { ...text, text: exactCopy[2], y: 500 },
  ] };
  const options = { format: 'Story', exactCopy };
  const draft = validDraft(raw, null, options);
  assert.deepEqual([draft.width, draft.height], [1080, 1920]);
  assert.deepEqual(draft.elements.map((item) => item.text), exactCopy);
  assert.equal(validDraft({ ...raw, elements: raw.elements.slice(0, 2) }, null, options), null);
  const local = localDraft('Design a price announcement', null, options);
  assert.deepEqual([local.width, local.height], [1080, 1920]);
  assert.deepEqual(local.elements.filter((item) => item.type === 'text').map((item) => item.text), exactCopy);
});

test('a real-estate draft contains separate photos, text, mask, fade, and metallic callout', () => {
  const source = localDraft('Recreate this reference as an editable design.', { realEstate: true, src: 'data:image/jpeg;base64,YQ==' });
  const { elements } = newDesign(source).pages[0];
  assert.equal(elements.filter((item) => item.type === 'image').length, 2);
  assert.ok(elements.every((item) => !item.src || item.src.startsWith('/art/')));
  assert.equal(elements.find((item) => item.label === 'Agent portrait').mask.kind, 'Sweep');
  assert.ok(elements.find((item) => item.label === 'Room darkening overlay').gradient);
  assert.ok(elements.find((item) => item.label === 'Gold callout').gradient.middle);
  assert.ok(elements.some((item) => item.font === 'Pinyon Script'));
});

test('a layout reference uses the supplied photos and new copy in separate layers', () => {
  const reference = { src: 'data:image/jpeg;base64,YQ==', realEstate: true };
  const uploads = [
    { src: 'data:image/webp;base64,Yg==', label: 'Agent portrait' },
    { src: 'data:image/webp;base64,Yw==', label: 'Living room' },
  ];
  const exactCopy = ['Northstar Realty', 'HELLO@example.test', 'Northstar Realty'];
  const options = { exactCopy, uploads };
  const frame = { x: 20, y: 15, w: 300, h: 110 };
  const raw = { width: 900, height: 900, background: '#111111', elements: [
    { type: 'image', ...frame, asset: 'upload-2' },
    { type: 'image', ...frame, asset: 'upload-1', x: 440, src: 'https://invalid.test/photo', mask: { kind: 'Sweep' } },
    { type: 'text', ...frame, text: 'Original reference headline' },
    ...exactCopy.map((text, copyIndex) => ({ type: 'text', ...frame, text: text.toLowerCase(), copyIndex })),
  ] };
  const draft = validDraft(raw, reference, options);
  assert.deepEqual(draft.elements.filter((item) => item.type === 'text').map(({ text }) => text), exactCopy);
  assert.deepEqual(draft.elements.filter((item) => item.type === 'image').map(({ src, label }) => ({ src, label })), uploads.toReversed());
  assert.equal(draft.elements[1].mask.kind, 'Sweep');
  assert.equal(validDraft({ ...raw, elements: raw.elements.slice(1) }, reference, options), null);
  assert.equal(validDraft({ ...raw, elements: [{ ...raw.elements[0], x: 990 }, ...raw.elements.slice(1)] }, reference, options), null);
  const local = localDraft('Create a real estate flyer', reference, options);
  assert.deepEqual(local.elements.filter((item) => item.type === 'text').map(({ text }) => text), exactCopy);
  assert.deepEqual(local.elements.filter((item) => item.type === 'image').map(({ src, label }) => ({ src, label })), uploads);
});

test('a preview edits selected unlocked targets and does not change the input page', () => {
  const page = newDesign(localDraft('Create a black-and-gold real estate flyer')).pages[0];
  const portrait = page.elements.find((item) => item.label === 'Agent portrait');
  const room = page.elements.find((item) => item.label === 'Living room');
  const gold = page.elements.find((item) => item.label === 'Gold callout');
  gold.locked = true;
  const raw = localEdits('Make this crop wider and use brushed gold', [portrait, room, gold]);
  const output = applyChatEdits(page, [portrait.id, gold.id], raw);
  assert.deepEqual(output.changes, [portrait.id]);
  const after = output.page.elements.find((item) => item.id === portrait.id);
  assert.equal(after.crop.zoom, 1);
  assert.equal(after.src, portrait.src);
  assert.equal(after.mask, portrait.mask);
  assert.equal(portrait.crop.zoom, 1.16);
  assert.equal(output.page.elements.find((item) => item.id === room.id), room);
  assert.equal(applyChatEdits({ ...page, locked: true }, [portrait.id], raw).changes.length, 0);
});

test('reference content fills exact slots without changing the rebuilt composition', () => {
  const portrait = { type: 'image', label: 'Portrait', section: 'Portrait', x: 405, y: 5, w: 430, h: 545,
    src: '/art/real-estate-portrait.webp', mask: { kind: 'Sweep', curve: 0.48, color: '#d4af37', width: 3 } };
  const room = { ...portrait, section: 'Room', x: 5, w: 580, label: 'Room photo', src: '/art/interior.webp', mask: undefined };
  const contact = { type: 'shape', kind: 'Rectangle', x: 5, y: 670, w: 830, h: 100, color: '#f0eadc' };
  const text = { type: 'text', x: 25, y: 170, w: 310, h: 60, size: 30, font: 'Pinyon Script', text: 'Original headline' };
  const layout = { width: 840, height: 840, elements: [room, portrait, contact, text,
    { ...text, y: 680, text: 'Original contact' }, { ...text, y: 720, text: 'Unused contact' }] };
  const slots = referenceSlots(layout);
  assert.deepEqual(slots.map(({ slot }) => slot), [0, 1, 3, 4, 5]);
  assert.ok(slots.every((slot) => !Object.hasOwn(slot, 'src')));
  const options = { uploads: [{ label: 'New portrait', src: 'data:image/webp;base64,Yg==' }],
    exactCopy: ['Exact new headline', 'mail@example.test'] };
  const mapping = { text: [{ slot: 3, copyIndex: 0, x: 0, font: 'DM Sans' }, { slot: 4, copyIndex: 1 }],
    photos: [{ slot: 1, uploadIndex: 0, x: 0, mask: null }],
    generate: [{ slot: 1, prompt: 'Never replace the uploaded portrait' }, { slot: 0, prompt: 'A warm living room' }] };
  const filled = fillReferenceSlots(layout, mapping, options);
  assert.deepEqual(filled.elements, [
    { ...room, artwork: { prompt: 'A warm living room' } },
    { ...portrait, ...options.uploads[0], crop: { x: 0, y: 0, zoom: 1 }, artwork: { uploaded: true } },
    contact,
    { ...text, text: options.exactCopy[0] },
    { ...text, y: 680, text: options.exactCopy[1] },
  ]);
  assert.equal(layout.elements[3].text, 'Original headline');
  assert.equal(fillReferenceSlots(layout, { ...mapping, photos: [{ slot: 2, uploadIndex: 0 }] }, options), null);
  assert.equal(fillReferenceSlots(layout, { ...mapping, text: [{ slot: 3, copyIndex: 0 }, { slot: 4, copyIndex: 0 }] }, options), null);
});

test('reference reconstruction repairs a shared midpoint reported as the left text edge', () => {
  const text = { type: 'text', y: 45, h: 90, size: 40, text: 'Centered', align: 'center' };
  const shape = { type: 'shape', x: 315, y: 1010, w: 450, h: 120 };
  const raw = { title: 'Newsletter', width: 1080, height: 2400, background: '#ffffff', elements: [
    { ...text, x: 540, w: 960 }, shape, { ...text, x: 540, y: 1030, w: 400, text: 'CTA' },
    { ...text, x: 80, w: 400, text: 'Left column heading' },
    { ...text, x: 540, w: 300, align: 'left', text: 'Right column' },
  ] };
  const layout = referenceLayout(raw);
  assert.deepEqual(layout.elements.map(({ x }) => x), [60, 315, 340, 80, 540]);
  assert.equal(referenceLayout({ ...raw, elements: [{ ...text, x: 540, w: 300 }] }).elements[0].x, 540);
});

test('reference approvals bill only the selected frames and preserve their individual notes', () => {
  const region = { left: 0, top: 0, right: 1, bottom: 0.2 };
  const header = { type: 'image', asset: 'artwork', label: 'Woodgrain banner', x: 0, y: 0, w: 1000, h: 400,
    artworkPrompt: 'Mascot over a woodgrain banner', referenceCrop: { ...region, isolated: true } };
  const photos = [
    { ...header, asset: 'interior', label: 'Supporting photo', y: 800, referenceCrop: undefined },
    { ...header, label: 'Product photo', y: 1100, h: 500, referenceCrop: { left: 0, top: 0, right: 1, bottom: 1, isolated: true } },
    { ...header, label: 'Texture', y: 1600, referenceCrop: undefined },
  ];
  const headline = { type: 'text', text: 'Original headline', x: 40, y: 450, w: 920, h: 80 };
  const button = { type: 'shape', kind: 'Rectangle', x: 40, y: 600, w: 300, h: 80 };
  const raw = { width: 1000, height: 2000, referenceView: 'flat', background: '#ffffff',
    elements: [header, headline, button, ...photos] };
  const layout = referenceLayout(raw, undefined, [460, 1120]);
  assert.equal(layout.width, 821);
  assert.equal(layout.elements[0].w, 821);
  assert.deepEqual(layout.elements[0].artwork.region, region);
  assert.equal(layout.elements[0].artwork.isolated, true);
  assert.equal(layout.elements[4].artwork.isolated, false);
  assert.deepEqual(layout.elements[4].artwork.region, { left: 0, top: 0.55, right: 1, bottom: 0.8 });
  assert.equal(referenceLayout({ ...raw, referenceView: 'mockup' }, undefined, [460, 1120]).width, 1000);
  assert.equal(referenceArtworkAspect(821, 400), '2:1');
  const planned = fillReferenceSlots(layout, {});
  assert.deepEqual(referenceArtworkJobs(planned, {}), []);
  const choices = { 0: { selected: true, notes: ' Change the trees to blue. ' }, 2: { selected: true },
    3: { selected: false, notes: 'Do not pass this note on' },
    4: { selected: true, notes: 'Use sandstone' }, 5: { selected: true } };
  assert.deepEqual(referenceArtworkJobs(planned, choices).map(({ label, notes }) => ({ label, notes })), [
    { label: 'Woodgrain banner', notes: 'Change the trees to blue.' },
    { label: 'Product photo', notes: 'Use sandstone' },
  ]);

  const upload = { label: 'My product', src: 'data:image/png;base64,AAAB' };
  const draft = fillReferenceSlots(layout, { photos: [{ slot: 4, uploadIndex: 0 }], text: [{ slot: 1, copyIndex: 0 }] },
    { exactCopy: ['My new headline'], uploads: [upload] });
  assert.equal(draft.elements[4].src, upload.src);
  assert.deepEqual(draft.elements[4].artwork, { uploaded: true });
  assert.equal(draft.elements[1].text, 'My new headline');
  assert.deepEqual(draft.elements[2], layout.elements[2]);
  assert.deepEqual(referenceArtworkJobs(draft, choices).map(({ label }) => label), ['Woodgrain banner', 'Texture']);
});

test('the matching flyer uses its native reconstruction and keeps service and contact roles', () => {
  const raw = { width: 1080, height: 1080, background: '#110f0e', elements: [
    { type: 'text', x: 10, y: 10, w: 400, h: 60,
      text: 'Guiding you home\nYour trusted\nReal estate\nExceptional service\nServices provided\nhello@youremail.com' },
  ] };
  const layout = referenceLayout(raw);
  const slots = referenceSlots(layout);
  assert.equal(slots.filter(({ type }) => type === 'image').length, 2);
  const portrait = layout.elements.find((item) => item.section === 'Portrait');
  const services = slots.find((item) => item.section === 'Services');
  assert.equal(portrait.mask.kind, 'Sweep');
  assert.ok(portrait.y + portrait.h < services.y);
  assert.deepEqual(matchReferenceCopy(layout, ['Buying', 'maya@example.test']).map(({ slot }) => layout.elements[slot].text),
    ['BUYING', 'HELLO@EXAMPLE.COM']);
  const textSlots = slots.filter(({ type }) => type === 'text');
  assert.ok(textSlots.length <= maxCopyLines, 'the copy field accepts every text slot in this layout');
  const exactCopy = textSlots.map((_, index) => `Replacement line ${index + 1}`);
  const mapping = { text: textSlots.map(({ slot }, copyIndex) => ({ slot, copyIndex })) };
  assert.deepEqual(fillReferenceSlots(layout, mapping, { exactCopy }).elements
    .filter(({ type }) => type === 'text').map(({ text }) => text), exactCopy);
  const unrelated = referenceLayout({ ...raw, elements: [{ ...raw.elements[0], text: 'Real estate services provided' }] });
  assert.equal(unrelated.elements.length, 1);
  assert.equal(referenceLayout(raw, 'Story').height, 1920);
});

test('a circle over the callout surfaces overlapping targets for review', () => {
  const page = newDesign(localDraft('Black and gold real estate')).pages[0];
  const points = [{ x: 52, y: 594 }, { x: 475, y: 594 }, { x: 475, y: 713 }, { x: 52, y: 713 }];
  const ids = circledLayers(points, page.elements);
  assert.ok(ids.includes(page.elements.find((item) => item.label === 'Gold callout').id));
  assert.ok(!ids.includes(page.elements.find((item) => item.label === 'Agent portrait').id));
  assert.deepEqual(circledLayers(points.slice(0, 2), page.elements), []);
});

test('a chat photo fade adds an independent native overlay with the same mask', () => {
  const page = newDesign(localDraft('Create a real estate flyer')).pages[0];
  const portrait = page.elements.find((item) => item.label === 'Agent portrait');
  const index = page.elements.indexOf(portrait);
  const result = applyChatEdits(page, [portrait.id], localEdits('darken the photo', [portrait]));
  assert.deepEqual(result.changes, [portrait.id]);
  assert.deepEqual(result.page.elements[index], portrait);
  assert.equal(result.page.elements[index + 1].label, 'Photo fade');
  assert.deepEqual(result.page.elements[index + 1].overlayMask, portrait.mask);
  assert.equal(result.page.elements.length, page.elements.length + 1);
});

test('provider output is restricted to native layer fields and known image assets', () => {
  const geometry = { x: 10, y: 20, w: 230, h: 75 };
  const input = { title: 'Design', width: 720, height: 850, background: '#222122', elements: [
    { ...geometry, type: 'image', asset: 'https://example.invalid/image.png' },
    { ...geometry, type: 'image', asset: 'coast', crop: { zoom: -5, y: 0.2 } },
    { ...geometry, type: 'text', text: 'Editable text', lock: true, size: 42, font: 'Pinyon Script' },
    { ...geometry, type: 'shape', gradient: { from: 'bad', to: '#222222' } },
  ] };
  const [image, text, shape] = validDraft(input).elements;
  assert.equal(image.src, '/art/coast.webp');
  assert.deepEqual(image.crop, { x: 0, y: 0.2, zoom: 1 });
  assert.equal(text.lock, undefined);
  assert.equal(text.font, 'Pinyon Script');
  assert.equal(shape.gradient, undefined);
  assert.equal(validDraft({ ...input, width: 1 }), null);
  assert.deepEqual(imageMask({ sweptEdge: '#aa9988' }), { kind: 'Sweep', curve: 0.43, width: 3, color: '#aa9988' });
  assert.deepEqual(imageMask({ sweptEdge: '#aa9988', mask: { kind: 'Rectangle' } }), { kind: 'Rectangle' });
});
