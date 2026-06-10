// 리뷰용 추가 테스트 (검증 전용)
import assert from 'node:assert/strict';
import { autoSliceAlpha, autoSliceGrid } from '../js/slicer.js';
import { toUnityRect, buildJsonExport, buildUnityEditorScript } from '../js/exporter.js';

function makeImage(width, height, pixels) {
  const data = new Uint8ClampedArray(width * height * 4);
  for (const [x, y, a] of pixels) {
    data[(y * width + x) * 4 + 3] = a;
  }
  return { width, height, data };
}

// 1. 8방향(대각선) 연결: 대각선으로만 이어진 픽셀은 한 컴포넌트
{
  const img = makeImage(8, 8, [[1, 1, 255], [2, 2, 255], [3, 3, 255]]);
  const rects = autoSliceAlpha(img, { minWidth: 1, minHeight: 1 });
  assert.equal(rects.length, 1, 'diagonal pixels form one component');
  assert.deepEqual(
    { x: rects[0].x, y: rects[0].y, w: rects[0].w, h: rects[0].h },
    { x: 1, y: 1, w: 3, h: 3 }
  );
}

// 2. alphaThreshold 경계: alpha == threshold 는 투명 취급(알파 > threshold만 픽셀)
{
  const img = makeImage(8, 8, [[1, 1, 10], [4, 4, 11]]);
  const rects = autoSliceAlpha(img, { alphaThreshold: 10, minWidth: 1, minHeight: 1 });
  assert.equal(rects.length, 1, 'alpha == threshold excluded, alpha > threshold included');
  assert.equal(rects[0].x, 4);
}

// 3. 병합 체인: A-B 3px, B-C 3px (A-C는 멀어도) mergeDistance 3이면 전부 하나로
{
  const pixels = [];
  for (const x0 of [0, 12, 24]) {
    for (let x = x0; x < x0 + 9; x++) for (let y = 0; y < 4; y++) pixels.push([x, y, 255]);
  }
  const img = makeImage(48, 8, pixels);
  const rects = autoSliceAlpha(img, { mergeDistance: 3, minWidth: 1, minHeight: 1 });
  assert.equal(rects.length, 1, 'chained merge collapses to one');
  assert.equal(rects[0].x, 0);
  assert.equal(rects[0].w, 33);
}

// 4. 큰 이미지에서 재귀 없는 flood fill (2048x2048 전체 불투명)
{
  const w = 2048, h = 2048;
  const data = new Uint8ClampedArray(w * h * 4).fill(255);
  const t0 = Date.now();
  const rects = autoSliceAlpha({ width: w, height: h, data }, {});
  const ms = Date.now() - t0;
  assert.equal(rects.length, 1, 'single component on full image');
  assert.deepEqual(
    { x: rects[0].x, y: rects[0].y, w: rects[0].w, h: rects[0].h },
    { x: 0, y: 0, w: 2048, h: 2048 }
  );
  console.log(`  2048x2048 flood fill: ${ms}ms`);
}

// 4-1. 노이즈성 알파(컴포넌트 다수)에서 mergeBoxes 성능: 1024x1024, 2px 간격 점 262k개
{
  const w = 1024, h = 1024;
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y += 2) for (let x = 0; x < w; x += 2) data[(y * w + x) * 4 + 3] = 255;
  const t0 = Date.now();
  const rects = autoSliceAlpha({ width: w, height: h, data }, { minWidth: 1, minHeight: 1 });
  const ms = Date.now() - t0;
  assert.equal(rects.length, 262144, 'every dot is its own rect');
  assert.ok(ms < 1000, `1024x1024 noise must finish under 1s, took ${ms}ms`);
  console.log(`  1024x1024 noise (262k components): ${ms}ms`);
}

// 5. padding 후 min 필터 순서: 3x3 덩어리 + padding 1 -> 5x5 -> minWidth 4 통과
{
  const pixels = [];
  for (let x = 5; x < 8; x++) for (let y = 5; y < 8; y++) pixels.push([x, y, 255]);
  const img = makeImage(16, 16, pixels);
  const rects = autoSliceAlpha(img, { minWidth: 4, minHeight: 4, padding: 1 });
  assert.equal(rects.length, 1, 'min filter applied after padding');
  assert.equal(rects[0].w, 5);
}

// 6. 그리드 cellCount: offset+padding 포함, 마지막 셀이 이미지 안에 들어가는지
{
  const rects = autoSliceGrid(100, 60, {
    mode: 'cellCount', columns: 3, rows: 2, offsetX: 5, offsetY: 2, paddingX: 4, paddingY: 3,
  });
  assert.equal(rects.length, 6);
  for (const r of rects) {
    assert.ok(r.x + r.w <= 100 && r.y + r.h <= 60, `cell inside image: ${JSON.stringify(r)}`);
    assert.ok(r.x >= 0 && r.y >= 0);
  }
  // availW = 100-5-2*4 = 87, cw = 29; availH = 60-2-3 = 55, ch = 27
  assert.equal(rects[0].w, 29);
  assert.equal(rects[0].h, 27);
  assert.equal(rects[1].x, 5 + 29 + 4);
}

// 7. 그리드 cellSize: 이미지가 셀 크기의 배수가 아니면 부분 셀 제외
{
  const rects = autoSliceGrid(70, 40, { mode: 'cellSize', cellWidth: 32, cellHeight: 32 });
  assert.equal(rects.length, 2, 'partial cells dropped');
}

// 8. toUnityRect 불변식: unityY + h + topY == imageHeight, 1px rect 포함
{
  for (const [y, h, H] of [[0, 1, 64], [63, 1, 64], [10, 20, 100], [0, 100, 100]]) {
    const u = toUnityRect({ x: 0, y, w: 1, h }, H);
    assert.equal(u.y + h + y, H, `invariant for y=${y},h=${h},H=${H}`);
    assert.ok(u.y >= 0);
  }
}

// 9. JSON과 C# 스크립트의 Unity 좌표 일치
{
  const rects = [
    { id: '1', name: 'a', x: 3, y: 7, w: 11, h: 13 },
    { id: '2', name: 'b', x: 50, y: 90, w: 14, h: 10 },
  ];
  const json = buildJsonExport(rects, 128, 100, 't');
  const cs = buildUnityEditorScript(rects, 128, 100, 't', {});
  for (const s of json.sprites) {
    const lit = `new Rect(${s.unityRect.x}f, ${s.unityRect.y}f, ${s.unityRect.width}f, ${s.unityRect.height}f)`;
    assert.ok(cs.includes(lit), `C# literal matches JSON: ${lit}`);
  }
}

// 10. 빈 rects로 C# 생성 시 undefined 누출 없음
{
  const cs = buildUnityEditorScript([], 32, 32, 't', {});
  assert.ok(!cs.includes('undefined'));
  assert.ok(!cs.includes('NaN'));
}

// 11. 잘못된 pivot 키 -> Center 폴백
{
  const cs = buildUnityEditorScript([{ id: '1', name: 's', x: 0, y: 0, w: 8, h: 8 }], 8, 8, 't', { pivot: 'Custom' });
  assert.ok(cs.includes('SpriteAlignment.Center'));
}

// 12. trimEmpty: 알파 1인 셀은 비어있지 않음(완전 투명만 제외)
{
  const img = makeImage(32, 16, [[2, 2, 1]]);
  const rects = autoSliceGrid(32, 16, { mode: 'cellSize', cellWidth: 16, cellHeight: 16, trimEmpty: true }, img);
  assert.equal(rects.length, 1, 'alpha=1 cell kept, fully transparent cell trimmed');
  assert.equal(rects[0].x, 0);
}

// 13. 이름에 백슬래시/따옴표 -> C# 이스케이프
{
  const cs = buildUnityEditorScript([{ id: '1', name: 'a\\b"c', x: 0, y: 0, w: 8, h: 8 }], 8, 8, 'x\\y');
  assert.ok(cs.includes('new SliceData("a\\\\b\\"c"'));
  assert.ok(cs.includes('TextureName = "x\\\\y"'));
}

console.log('review.extra.test.mjs: all tests passed');
