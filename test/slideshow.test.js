import assert from 'node:assert/strict';
import { test } from 'node:test';
import { newDesign, reelFormat, templates } from '../src/design.js';
import { slideshowFrame, slideshowTimeline, slideDuration } from '../src/slideshow.js';

const red = { id: 'red', duration: 1.2 };
const blue = { id: 'blue', duration: 0.8 };
const hidden = { id: 'hidden', duration: 3, hidden: true };

test('reel timeline follows current order and skips hidden slides', () => {
  const timeline = slideshowTimeline([blue, hidden, red], 'cut');
  assert.equal(timeline.frameCount, 60);
  assert.equal(slideshowFrame(timeline, 23).from, blue);
  assert.equal(slideshowFrame(timeline, 24).from, red);
  assert.equal(slideshowFrame(timeline, 60).from, red);
  assert.equal(slideshowFrame(slideshowTimeline([hidden]), 0), null);
});

test('dissolve straddles the cut without changing sequence duration', () => {
  const timeline = slideshowTimeline([red, blue], 'dissolve');
  assert.equal(timeline.frameCount, 60);
  assert.deepEqual(slideshowFrame(timeline, 29), { from: red, to: null, mix: 0 });
  assert.deepEqual(slideshowFrame(timeline, 36), { from: red, to: blue, mix: 0.5 });
  assert.deepEqual(slideshowFrame(timeline, 42), { from: blue, to: null, mix: 0 });
});

test('older pages get a default duration and reel templates create independent slide layers', () => {
  assert.equal(slideDuration({}), 3);
  assert.equal(slideDuration({ duration: '1.2' }), 3);
  assert.equal(slideDuration({ duration: 1.25 }), 1.3);
  const template = templates.find(({ format }) => format === reelFormat.label);
  const project = newDesign(template);
  assert.deepEqual(project.pages.map(slideDuration), [3, 4, 3]);
  assert.equal(new Set(project.pages.flatMap(({ elements }) => elements.map(({ id }) => id))).size,
    project.pages.flatMap(({ elements }) => elements).length);
  assert.notEqual(project.pages[0].elements[0], template.pages[0].elements[0]);
});
