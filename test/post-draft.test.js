import test from 'node:test';
import assert from 'node:assert/strict';
import { newDesign, templates } from '../src/design.js';
import { validDraft } from '../src/design-chat.js';
import { fitLayerText, layoutIssues, selectionUnits, tidySelection } from '../src/post-draft.js';

const design = { width: 800, height: 600 };
const measure = ({ x, y, w, size, text }) => {
  const height = size * Math.ceil(size * text.length / w);
  return { height: height + 5, boxes: [{ x, y, w, h: height }] };
};
const textLayer = { id: 'email', type: 'text', text: 'a.long.email@sample.example', x: 110, y: 500, w: 165, size: 30 };

test('Fit keeps the exact text and frame position while clearing a card and label collision', () => {
  const card = { type: 'shape', kind: 'Rectangle', x: 70, y: 480, w: 400, h: 105 };
  const label = { ...textLayer, id: 'label', y: 545, size: 12, text: 'EMAIL' };
  const page = { elements: [card, textLayer, label] };
  const [issue] = layoutIssues(page, design, measure);
  assert.equal(issue.id, textLayer.id);
  assert.equal(issue.reasons.length, 3);
  const fitted = fitLayerText(page, design, textLayer.id, measure);
  assert.deepEqual({ ...fitted, size: textLayer.size, h: undefined }, { ...textLayer, h: undefined });
  assert.ok(fitted.size >= 12);
  assert.deepEqual(layoutIssues({ elements: [card, fitted, label] }, design, measure), []);
  assert.equal(fitLayerText({ ...page, locked: true }, design, textLayer.id, measure), null);
});

test('Fit respects the readable font floor and deliberate overlaps', () => {
  const text = { ...textLayer, y: 595, size: 14 };
  assert.equal(fitLayerText({ elements: [text] }, design, text.id, measure), null);
  const base = { ...textLayer, y: 100, size: 16, text: 'Headline' };
  assert.deepEqual(layoutIssues({ elements: [base, { ...base, id: 'script', placement: 'free' }] }, design, measure), []);
});

test('Tidy up evenly spaces groups without rearranging their children', () => {
  const items = [[30, 220], [260, 220], [490, 220], [650, 240]].flatMap(([x, y], index) => [
    { id: `body-${index}`, groupId: `service-${index}`, x, y, w: 140, h: 100 },
    { id: `icon-${index}`, groupId: `service-${index}`, x: x + 10, y: y + 10, w: 15, h: 15 },
  ]);
  const units = selectionUnits(items);
  const shifts = tidySelection(units, design);
  const newX = units.map((unit) => unit.x + shifts.get(unit.id).x);
  assert.equal(units.length, 4);
  newX.forEach((x, i) => assert.ok(Math.abs(x - (30 + i * 620 / 3)) < 0.001));
  units.forEach((unit) => {
    assert.equal(unit.y + shifts.get(unit.id).y, 230);
    assert.equal(shifts.get(unit.members[0].id), shifts.get(unit.members[1].id));
  });
  assert.equal(tidySelection(units, { ...design, width: 500 }), null);
});

test('flyer and AI draft keep named sections and editable service groups in independent copies', () => {
  const template = templates.find(({ id }) => id === 'real-estate-partner');
  const source = newDesign(template);
  const copy = newDesign(template);
  const services = source.pages[0].elements.filter(({ section, groupId }) => section === 'Services' && groupId);
  assert.equal(selectionUnits(services).length, 4);
  assert.ok(services.every((item) => !copy.pages[0].elements.some(({ groupId }) => groupId === item.groupId)));
  const ai = validDraft({ ...design, background: '#ffffff', elements: [
    { ...textLayer, h: 30, section: 'Contact', module: 'contact-email' },
  ] });
  assert.equal(ai.elements[0].section, 'Contact');
  assert.equal(ai.elements[0].groupId, 'contact-email');
});
