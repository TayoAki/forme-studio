import assert from 'node:assert/strict';
import test from 'node:test';
import { alignToPage, copyPage, cropFrame, distributeOffsets, moveToBoundary, panCrop, resizeFromCorner, snapMove, visualInsets } from '../src/design.js';
import { convertDimension, validDimensions } from '../src/dimensions.js';
import { captionOf, layoutText, replaceStyledText, styleCharacters, textSegments } from '../src/text.js';

test('a copied page keeps its title and crop but owns independent IDs and crop data', () => {
  const page = { id: 'origin', title: 'Market', elements: [
    { id: 'photo', type: 'image', src: '/art/desert.webp', crop: { x: 0.5, y: -0.5, zoom: 2 } },
  ] };
  const duplicate = copyPage(page);
  assert.equal(duplicate.title, page.title);
  assert.notEqual(duplicate.id, page.id);
  assert.notEqual(duplicate.elements[0].id, page.elements[0].id);
  assert.equal(duplicate.elements[0].src, page.elements[0].src);
  assert.deepEqual(duplicate.elements[0].crop, page.elements[0].crop);
  assert.notEqual(duplicate.elements[0].crop, page.elements[0].crop);
});

test('a crop ratio changes the centered frame and leaves the source untouched', () => {
  const image = { x: 30, y: 50, w: 100, h: 80, src: '/art/desert.webp' };
  assert.deepEqual(cropFrame(image, 1), { x: 40, y: 50, w: 80, h: 80 });
  assert.deepEqual(cropFrame(image, 0), { x: 30, y: 50, w: 100, h: 80 });
  assert.equal(image.w, 100);
});

test('uniform resize scales text and leaves the opposite rotated corner anchored', () => {
  const text = { type: 'text', size: 20, x: 100, y: 120, w: 120, h: 60, rotation: 90 };
  const result = resizeFromCorner(text, -30, 60, true);
  assert.deepEqual([result.w, result.h, result.size], [180, 90, 30]);
  const corner = ({ x, y, w, h }) => [x + w / 2 + h / 2, y + h / 2 - w / 2];
  assert.deepEqual(corner(result), corner(text));
});

test('rotation-aware page alignment uses visible bounds and preserves layer order by ID', () => {
  const item = { id: 'back', x: 10, y: 20, w: 40, h: 20, rotation: 90 };
  const alignment = Object.fromEntries(alignToPage(item, 100, 100));
  assert.ok(Math.abs(alignment.Left.x - (-10)) < 0.00001);
  assert.ok(Math.abs(alignment.Bottom.y - 70) < 0.00001);
  assert.equal(alignment.Center.x, 30);
  const layer = { id: 'front' };
  assert.deepEqual(moveToBoundary([item, layer], item.id, true), [layer, item]);
  assert.deepEqual(moveToBoundary([item, layer], layer.id, false), [layer, item]);
});

test('Position reports rotated visual origins without changing the stored element frame', () => {
  const item = { x: 100, y: 120, w: 240, h: 120, rotation: 90 };
  const offset = visualInsets(item);
  assert.deepEqual([item.x - offset.x, item.y - offset.y].map(Math.round), [160, 60]);
});

test('a side handle changes only one dimension and keeps the opposite edge anchored', () => {
  const box = { x: 100, y: 120, w: 240, h: 120 };
  assert.deepEqual(resizeFromCorner(box, -40, 20, false, [-1, 0]), { x: 60, y: 120, w: 280, h: 120 });
});

test('direct crop panning is clamped and respects rotation and flipping', () => {
  const crop = { x: 0, y: 0, zoom: 1 };
  const image = { naturalWidth: 80, naturalHeight: 40 };
  const item = { w: 40, h: 40, crop };
  assert.deepEqual(panCrop(item, image, 10, 0), { ...crop, x: -0.5 });
  assert.deepEqual(panCrop({ ...item, rotation: 90, flipX: true }, image, 0, 10), { ...crop, x: 0.5 });
  assert.deepEqual(panCrop(item, image, -500, 0), { ...crop, x: 1 });
  assert.equal(item.crop, crop);
});

test('dimension conversion keeps empty inputs and gives US Letter canonical pixel dimensions', () => {
  assert.equal(convertDimension('', 'in'), '');
  assert.equal(convertDimension(96, 'px', 'in'), 1);
  assert.deepEqual([convertDimension(8.5, 'in'), convertDimension(11, 'in')], [816, 1056]);
  assert.equal(convertDimension(25.4, 'mm'), 96);
  assert.equal(validDimensions(40, 8000), true);
  assert.equal(validDimensions('', 600), false);
  assert.equal(validDimensions(0, 600), false);
  assert.equal(validDimensions(8001, 600), false);
});

test('snapping returns the nearest guide per axis when within tolerance', () => {
  const item = { x: 10, y: 20, w: 40, h: 20 };
  const page = { x: 0, y: 0, w: 200, h: 200 };
  assert.deepEqual(snapMove(item, [page], 67, 55, 5), { dx: 70, dy: 55, guideX: 100, guideY: undefined });
});

test('distribution spaces visible edges and keeps the outer layers stationary', () => {
  const items = [
    { id: 'last', x: 180, y: 0, w: 40, h: 20 },
    { id: 'middle', x: 45, y: 0, w: 20, h: 20 },
    { id: 'first', x: 10, y: 0, w: 30, h: 20 },
  ];
  assert.deepEqual([...distributeOffsets(items, 'x')], [['first', 0], ['middle', 55], ['last', 0]]);
});

test('text style runs preserve adjacent characters through insertion and deletion', () => {
  const original = { text: 'Market today' };
  const styled = { ...original, runs: styleCharacters(original, 0, 6, { weight: 800, align: 'center' }) };
  assert.deepEqual(textSegments(styled), [
    { text: 'Market', style: { weight: 800 } }, { text: ' today', style: {} },
  ]);
  const replaced = replaceStyledText(styled, 'Markets now');
  assert.deepEqual(textSegments(replaced), [
    { text: 'Markets now', style: { weight: 800 } },
  ]);
  const trimmed = replaceStyledText(styled, 'Mark today');
  assert.deepEqual(trimmed.runs, [{ start: 0, end: 4, style: { weight: 800 } }]);
});

test('shape captions are centered within the shape and lay out mixed formatting', () => {
  const shape = { type: 'shape', x: 10, y: 20, w: 100, h: 60,
    caption: { text: 'Go now', size: 10, runs: [{ start: 3, end: 6, style: { weight: 800 } }] } };
  const { parts, height } = layoutText(captionOf(shape), { measureText: (text) => ({ width: text.length * 5 }) });
  assert.deepEqual(parts.map(({ text, x, style }) => [text, x, style.weight]), [['Go ', 45, 400], ['now', 60, 800]]);
  assert.equal(parts[0].y + height / 2, shape.y + shape.h / 2);
});
