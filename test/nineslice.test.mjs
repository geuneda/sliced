import assert from 'node:assert/strict';
import { detectBorders, clampBorder, computeNineRegions, drawNineSlice } from '../js/nineslice.js';

// 픽셀 함수 fill(x, y) => [r, g, b, a] 로 합성 imageData 생성
function makeImage(width, height, fill) {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const [r, g, b, a] = fill(x, y);
      const i = (y * width + x) * 4;
      data[i] = r;
      data[i + 1] = g;
      data[i + 2] = b;
      data[i + 3] = a;
    }
  }
  return { width, height, data };
}

// 9-슬라이스용 합성 픽셀: 프레임 색은 수직 좌표에만 의존 (step 12 > tolerance 8)
function framePixel(x, y, frame, interior) {
  const px = x < frame.left || x >= frame.right ? (x + 1) * 12 : 0;
  const py = y < frame.top || y >= frame.bottom ? (y + 1) * 12 : 0;
  if (px === 0 && py === 0) return interior(x, y);
  return [px % 256, py % 256, 128, 255];
}

// detectBorders: 4px 프레임 + 균일 중앙부 -> border 4/4/4/4
{
  const frame = { left: 4, right: 16, top: 4, bottom: 12 };
  const img = makeImage(20, 16, (x, y) => framePixel(x, y, frame, () => [100, 100, 100, 255]));
  const border = detectBorders(img);
  assert.deepEqual(border, { left: 4, right: 4, top: 4, bottom: 4 });
}

// detectBorders: 비대칭 프레임 (left 3, right 5, top 2, bottom 6)
{
  const frame = { left: 3, right: 19, top: 2, bottom: 14 };
  const img = makeImage(24, 20, (x, y) => framePixel(x, y, frame, () => [50, 60, 70, 255]));
  const border = detectBorders(img);
  assert.deepEqual(border, { left: 3, right: 5, top: 2, bottom: 6 });
}

// detectBorders: tolerance 이내의 노이즈는 균일로 간주
{
  const frame = { left: 5, right: 15, top: 5, bottom: 15 };
  const img = makeImage(20, 20, (x, y) =>
    framePixel(x, y, frame, () => [100 + ((x + y) % 2) * 5, 100, 100, 255]));
  const border = detectBorders(img, { tolerance: 8, minStretch: 2 });
  assert.deepEqual(border, { left: 5, right: 5, top: 5, bottom: 5 });
}

// detectBorders: 균일 구간 없음 -> 3등분 폴백
{
  const img = makeImage(12, 9, (x, y) => [(x * 37 + y * 91) % 256, (x * 53) % 256, (y * 71) % 256, 255]);
  const border = detectBorders(img, { tolerance: 0, minStretch: 2 });
  assert.deepEqual(border, { left: 4, right: 4, top: 3, bottom: 3 });
}

// detectBorders: 완전 투명 픽셀은 RGB가 달라도 동일 취급
{
  const frame = { left: 3, right: 9, top: 3, bottom: 9 };
  const img = makeImage(12, 12, (x, y) =>
    framePixel(x, y, frame, () => [(x * 13) % 256, (y * 17) % 256, 0, 0]));
  const border = detectBorders(img);
  assert.deepEqual(border, { left: 3, right: 3, top: 3, bottom: 3 });
}

// clampBorder: 제약 내 값은 그대로 (정수화만)
{
  const b = clampBorder({ left: 4, right: 5, top: 6, bottom: 7 }, 32, 32);
  assert.deepEqual(b, { left: 4, right: 5, top: 6, bottom: 7 });
}

// clampBorder: left + right >= width -> 합이 width - 1 이하로 축소
{
  const b = clampBorder({ left: 20, right: 20, top: 2, bottom: 2 }, 32, 32);
  assert.ok(b.left + b.right < 32);
  assert.ok(b.left >= 0 && b.right >= 0);
  assert.deepEqual({ top: b.top, bottom: b.bottom }, { top: 2, bottom: 2 });
}

// clampBorder: 음수/소수 입력 정리
{
  const b = clampBorder({ left: -3, right: 2.6, top: 1.4, bottom: -1 }, 16, 16);
  assert.deepEqual(b, { left: 0, right: 3, top: 1, bottom: 0 });
}

// clampBorder: top + bottom >= height -> 합이 height - 1 이하로 축소
{
  const b = clampBorder({ left: 1, right: 1, top: 10, bottom: 10 }, 16, 10);
  assert.ok(b.top + b.bottom < 10);
}

// computeNineRegions: 9개 영역, 소스 좌표 검증
{
  const border = { left: 4, right: 6, top: 3, bottom: 5 };
  const regions = computeNineRegions(border, 20, 16, 40, 30);
  assert.equal(regions.length, 9);

  // 소스 열 폭 합 = srcW, 행 높이 합 = srcH (각 행/열에서)
  for (let row = 0; row < 3; row++) {
    const r = regions.slice(row * 3, row * 3 + 3);
    assert.equal(r[0].sw + r[1].sw + r[2].sw, 20);
    assert.equal(r[0].sx, 0);
    assert.equal(r[1].sx, r[0].sx + r[0].sw);
    assert.equal(r[2].sx, r[1].sx + r[1].sw);
  }
  for (let col = 0; col < 3; col++) {
    const c = [regions[col], regions[3 + col], regions[6 + col]];
    assert.equal(c[0].sh + c[1].sh + c[2].sh, 16);
    assert.equal(c[0].sy, 0);
    assert.equal(c[1].sy, c[0].sy + c[0].sh);
    assert.equal(c[2].sy, c[1].sy + c[1].sh);
  }

  // 모서리는 원본 크기 유지
  assert.equal(regions[0].dw, 4);
  assert.equal(regions[0].dh, 3);
  assert.equal(regions[8].dw, 6);
  assert.equal(regions[8].dh, 5);

  // 대상 좌표 합 = dstW / dstH, 인접 영역 연속
  for (let row = 0; row < 3; row++) {
    const r = regions.slice(row * 3, row * 3 + 3);
    assert.equal(r[0].dw + r[1].dw + r[2].dw, 40);
    assert.equal(r[0].dx, 0);
    assert.equal(r[1].dx, r[0].dx + r[0].dw);
    assert.equal(r[2].dx, r[1].dx + r[1].dw);
  }
  for (let col = 0; col < 3; col++) {
    const c = [regions[col], regions[3 + col], regions[6 + col]];
    assert.equal(c[0].dh + c[1].dh + c[2].dh, 30);
    assert.equal(c[0].dy, 0);
    assert.equal(c[1].dy, c[0].dy + c[0].dh);
    assert.equal(c[2].dy, c[1].dy + c[1].dh);
  }
}

// computeNineRegions: target이 모서리 합보다 작으면 모서리 비율 축소
{
  const border = { left: 8, right: 8, top: 8, bottom: 8 };
  const regions = computeNineRegions(border, 24, 24, 8, 12);

  // 가로: dstW 8 < 16 -> 모서리 폭 4씩, 중앙 폭 0
  assert.equal(regions[0].dw, 4);
  assert.equal(regions[2].dw, 4);
  assert.equal(regions[1].dw, 0);
  assert.equal(regions[0].dw + regions[1].dw + regions[2].dw, 8);

  // 세로: dstH 12 < 16 -> 모서리 높이 6씩, 중앙 높이 0
  assert.equal(regions[0].dh, 6);
  assert.equal(regions[6].dh, 6);
  assert.equal(regions[3].dh, 0);
  assert.equal(regions[0].dh + regions[3].dh + regions[6].dh, 12);
}

// drawNineSlice: 가짜 ctx로 drawImage 호출과 smoothing 설정 검증
{
  const calls = [];
  const ctx = {
    imageSmoothingEnabled: true,
    drawImage: (...args) => calls.push(args.slice(1))
  };
  const img = { width: 24, height: 24 };
  drawNineSlice(ctx, img, { left: 8, right: 8, top: 8, bottom: 8 }, 48, 48);
  assert.equal(ctx.imageSmoothingEnabled, false);
  assert.equal(calls.length, 9);
  // 첫 행의 dw 합 = 48
  const row0 = calls.filter((c) => c[5] === 0);
  assert.equal(row0.reduce((s, c) => s + c[6], 0), 48);
}

// drawNineSlice: 0 크기 영역은 그리지 않음 (border 0 -> 중앙 1개만)
{
  const calls = [];
  const ctx = { imageSmoothingEnabled: true, drawImage: (...args) => calls.push(args) };
  const img = { width: 10, height: 10 };
  drawNineSlice(ctx, img, { left: 0, right: 0, top: 0, bottom: 0 }, 20, 20);
  assert.equal(calls.length, 1);
}

console.log('nineslice.test.mjs: all tests passed');
