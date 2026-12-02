import assert from 'node:assert/strict';
import test from 'node:test';
import { validDraft } from '../src/design-chat.js';
import { finalizeGeneratedLayout } from '../src/generated-layout.js';
import { layoutText } from '../src/text.js';

const canvas = {
  measureText(text) { return { width: text.length * Number(this.font.match(/([\d.]+)px/)[1]) / 2 }; },
};
const measure = (item) => layoutText(item, canvas).height + 5;
const text = (properties) => ({ type: 'text', text: 'Details', x: 65, y: 80, w: 500, h: 73, size: 24, ...properties });
const design = { width: 900, height: 1200, background: '#222222' };

test('AI drafts align nearby text and fit a wrapping title before the next block', () => {
  const headline = text({ text: 'Make room for summer', size: 60, lineHeight: 1.1 });
  const body = text({ x: 72, y: 153, size: 20 });
  const photo = { type: 'image', asset: 'coast', x: 0, y: 0, w: 900, h: 1200 };
  const overlappingScript = text({ text: 'Summer', x: 70, y: 115, placement: 'free' });
  const rule = { type: 'shape', x: 65, y: 200, w: 500, h: 2 };
  const { elements } = validDraft({ ...design, elements: [photo, headline, overlappingScript, body, rule] });
  const [image, title, script, copy, divider] = finalizeGeneratedLayout(elements, design, measure);
  assert.equal(image, elements[0]);
  assert.equal(divider.h, 2);
  assert.ok(measure(elements[1]) > headline.h);
  assert.equal(title.x, copy.x);
  assert.ok(title.size < headline.size && title.size >= headline.size * 0.7);
  assert.ok(title.y + title.h + 7 <= copy.y);
  assert.equal(title.text, headline.text);
  assert.equal(script.x, overlappingScript.x);
  assert.equal(script.y, overlappingScript.y);
  assert.ok(script.y < title.y + title.h);
  assert.equal(script.placement, 'free');
  assert.equal(elements[3].x, body.x);
});

test('named flows retain distinct column anchors and keep text inside the page', () => {
  const { elements } = validDraft({ ...design, elements: [
    text({ x: 640, w: 210, align: 'right', flow: 'services', y: 50 }),
    text({ x: 680, w: 190, align: 'right', flow: 'services', y: 1156 }),
    text({ x: 637, w: 220, align: 'right', flow: 'other-column', y: 80 }),
    text({ x: -70, w: 275, y: -10 }),
  ] });
  const [first, second, other, outside] = finalizeGeneratedLayout(elements, design, measure);
  assert.equal(first.x + first.w, 850);
  assert.equal(second.x + second.w, 850);
  assert.equal(other.x + other.w, 857);
  assert.ok(second.y + second.h <= design.height - 32);
  assert.ok(outside.x >= 32 && outside.y >= 32);
  assert.ok(!Object.hasOwn(second, 'flow'));
});

test('an aligned headline stack keeps its original type size when the next line can move', () => {
  const { elements } = validDraft({ ...design, elements: [
    text({ text: 'A HOME', y: 100, size: 48, h: 48, flow: 'heading' }),
    text({ text: 'FOR YOU', y: 148, size: 48, h: 48, flow: 'heading' }),
    text({ text: 'Ready when you are', y: 210, size: 18, h: 28, flow: 'heading' }),
  ] });
  const [first, second, third] = finalizeGeneratedLayout(elements, design, measure);
  assert.equal(first.size, 48);
  assert.equal(second.size, 48);
  assert.ok(second.y > 148);
  assert.equal(third.y, 210);
});

test('centered contact text keeps its cell anchor with extra side padding', () => {
  const card = { type: 'shape', kind: 'Rectangle', x: 65, y: 1000, w: 500, h: 100 };
  const { elements } = validDraft({ ...design, elements: [
    card,
    text({ text: 'HELLO@EXAMPLE.COM', x: 65, w: 164, size: 19, y: 1030, align: 'center', flow: 'email' }),
    text({ text: 'EMAIL', x: 65, w: 164, size: 13, y: 1055, align: 'center', flow: 'email-label' }),
  ] });
  const [background, address, label] = finalizeGeneratedLayout(elements, design, measure);
  assert.equal(background, elements[0]);
  assert.equal(address.x + address.w / 2, 147);
  assert.equal(label.x + label.w / 2, 147);
  assert.ok(address.w < 164 && address.size < 19);
  assert.ok(address.y + address.size < label.y);
});
