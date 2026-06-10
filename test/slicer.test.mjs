import { autoSliceAlpha, autoSliceGrid } from '../js/slicer.js';

let failed = 0;

function assert(cond, msg) {
  if (cond) {
    console.log('PASS: ' + msg);
  } else {
    failed += 1;
    console.error('FAIL: ' + msg);
  }
}

function makeImage(width, height, blobs) {
  const data = new Uint8ClampedArray(width * height * 4);
  for (const { x, y, w, h } of blobs) {
    for (let py = y; py < y + h; py++) {
      for (let px = x; px < x + w; px++) {
        const i = (py * width + px) * 4;
        data[i] = 255;
        data[i + 3] = 255;
      }
    }
  }
  return { width, height, data };
}

// autoSliceAlpha: 분리된 두 덩어리 -> Rect 2개
{
  const img = makeImage(64, 64, [
    { x: 2, y: 2, w: 10, h: 8 },
    { x: 30, y: 20, w: 12, h: 12 },
  ]);
  const rects = autoSliceAlpha(img, {});
  assert(rects.length === 2, 'autoSliceAlpha returns 2 rects, got ' + rects.length);
  const a = rects[0];
  const b = rects[1];
  assert(a.x === 2 && a.y === 2 && a.w === 10 && a.h === 8, 'first rect bounds correct');
  assert(b.x === 30 && b.y === 20 && b.w === 12 && b.h === 12, 'second rect bounds correct');
  assert(a.name === 'sprite_0' && b.name === 'sprite_1', 'names assigned in order');
  assert(a.id !== b.id, 'ids are unique');
}

// autoSliceAlpha: mergeDistance로 가까운 덩어리 병합
{
  const img = makeImage(64, 64, [
    { x: 2, y: 2, w: 8, h: 8 },
    { x: 14, y: 2, w: 8, h: 8 },
  ]);
  const separate = autoSliceAlpha(img, {});
  const merged = autoSliceAlpha(img, { mergeDistance: 4 });
  assert(separate.length === 2, 'gap 4 stays separate without merge, got ' + separate.length);
  assert(merged.length === 1, 'mergeDistance 4 merges into 1, got ' + merged.length);
  assert(merged[0].x === 2 && merged[0].w === 20, 'merged box spans both blobs');
}

// autoSliceAlpha: minWidth/minHeight 필터, padding 클램프
{
  const img = makeImage(32, 32, [
    { x: 0, y: 0, w: 2, h: 2 },
    { x: 10, y: 10, w: 8, h: 8 },
  ]);
  const filtered = autoSliceAlpha(img, { minWidth: 4, minHeight: 4 });
  assert(filtered.length === 1, 'small blob filtered out, got ' + filtered.length);
  const padded = autoSliceAlpha(makeImage(32, 32, [{ x: 10, y: 10, w: 8, h: 8 }]), { padding: 2 });
  assert(
    padded[0].x === 8 && padded[0].y === 8 && padded[0].w === 12 && padded[0].h === 12,
    'padding applied'
  );
  const edge = autoSliceAlpha(makeImage(16, 16, [{ x: 0, y: 0, w: 6, h: 6 }]), { padding: 4 });
  assert(edge[0].x === 0 && edge[0].y === 0 && edge[0].w === 10, 'padding clamped at image edge');
}

// autoSliceGrid: cellSize 모드 개수
{
  const rects = autoSliceGrid(64, 32, { mode: 'cellSize', cellWidth: 16, cellHeight: 16 });
  assert(rects.length === 8, 'cellSize 16x16 on 64x32 gives 8 cells, got ' + rects.length);
  assert(rects[0].x === 0 && rects[0].y === 0, 'first cell at origin');
  assert(rects[7].x === 48 && rects[7].y === 16, 'last cell position correct');
}

// autoSliceGrid: cellCount 모드 (내림)
{
  const rects = autoSliceGrid(100, 50, { mode: 'cellCount', columns: 3, rows: 2 });
  assert(rects.length === 6, 'cellCount 3x2 gives 6 cells, got ' + rects.length);
  assert(rects[0].w === 33 && rects[0].h === 25, 'cell size floored (33x25)');
}

// autoSliceGrid: offset/padding 반영
{
  const rects = autoSliceGrid(64, 64, {
    mode: 'cellSize',
    cellWidth: 16,
    cellHeight: 16,
    offsetX: 4,
    offsetY: 4,
    paddingX: 2,
    paddingY: 2,
  });
  assert(rects.length === 9, 'offset+padding grid gives 9 cells, got ' + rects.length);
  assert(rects[1].x === 22, 'paddingX applied between cells');
}

// autoSliceGrid: trimEmpty
{
  const img = makeImage(32, 16, [{ x: 0, y: 0, w: 16, h: 16 }]);
  const rects = autoSliceGrid(
    32,
    16,
    { mode: 'cellSize', cellWidth: 16, cellHeight: 16, trimEmpty: true },
    img
  );
  assert(rects.length === 1, 'trimEmpty removes transparent cell, got ' + rects.length);
}

if (failed > 0) {
  console.error(failed + ' test(s) failed');
  process.exit(1);
}
console.log('All tests passed');
