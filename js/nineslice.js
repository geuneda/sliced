// 9-슬라이스 계산 모듈. DOM 의존 없음 (node에서도 동작).

function pixelsSimilar(data, idxA, idxB, tolerance) {
  const aA = data[idxA + 3];
  const aB = data[idxB + 3];
  if (aA === 0 && aB === 0) return true;
  for (let c = 0; c < 4; c++) {
    if (Math.abs(data[idxA + c] - data[idxB + c]) > tolerance) return false;
  }
  return true;
}

function rowsSimilar(imageData, y1, y2, tolerance) {
  const { width, data } = imageData;
  for (let x = 0; x < width; x++) {
    if (!pixelsSimilar(data, (y1 * width + x) * 4, (y2 * width + x) * 4, tolerance)) {
      return false;
    }
  }
  return true;
}

function colsSimilar(imageData, x1, x2, tolerance) {
  const { width, height, data } = imageData;
  for (let y = 0; y < height; y++) {
    if (!pixelsSimilar(data, (y * width + x1) * 4, (y * width + x2) * 4, tolerance)) {
      return false;
    }
  }
  return true;
}

// 인접 라인이 모두 tolerance 이내인 연속 구간 [start, end) 목록
function findRuns(length, similar, minStretch) {
  const runs = [];
  let start = 0;
  for (let i = 1; i <= length; i++) {
    if (i === length || !similar(i - 1, i)) {
      if (i - start >= minStretch) runs.push({ start, end: i });
      start = i;
    }
  }
  return runs;
}

// 중앙에 가장 가까운 구간 선택 (거리 동률이면 더 긴 구간)
function pickRun(runs, length) {
  const center = length / 2;
  let best = null;
  let bestDist = Infinity;
  for (const run of runs) {
    const mid = (run.start + run.end) / 2;
    const dist = Math.abs(mid - center);
    const len = run.end - run.start;
    if (dist < bestDist || (dist === bestDist && best && len > best.end - best.start)) {
      best = run;
      bestDist = dist;
    }
  }
  return best;
}

export function detectBorders(imageData, opts = {}) {
  const tolerance = opts.tolerance ?? 8;
  const minStretch = opts.minStretch ?? 2;
  const { width, height } = imageData;

  const rowRuns = findRuns(height, (a, b) => rowsSimilar(imageData, a, b, tolerance), minStretch);
  const colRuns = findRuns(width, (a, b) => colsSimilar(imageData, a, b, tolerance), minStretch);

  const rowRun = pickRun(rowRuns, height);
  const colRun = pickRun(colRuns, width);

  const third = (n) => Math.floor(n / 3);
  const border = {
    left: colRun ? colRun.start : third(width),
    right: colRun ? width - colRun.end : third(width),
    top: rowRun ? rowRun.start : third(height),
    bottom: rowRun ? height - rowRun.end : third(height)
  };
  return clampBorder(border, width, height);
}

function clampAxis(a, b, size) {
  let lo = Math.max(0, Math.round(a) || 0);
  let hi = Math.max(0, Math.round(b) || 0);
  const maxSum = Math.max(0, size - 1);
  const sum = lo + hi;
  if (sum > maxSum) {
    lo = Math.floor((lo * maxSum) / sum);
    hi = maxSum - lo;
  }
  return [lo, hi];
}

export function clampBorder(border, imageWidth, imageHeight) {
  const [left, right] = clampAxis(border.left, border.right, imageWidth);
  const [top, bottom] = clampAxis(border.top, border.bottom, imageHeight);
  return { left, right, top, bottom };
}

// 9개 영역의 소스/대상 좌표 계산. target이 모서리 합보다 작으면 모서리를 비율 축소.
// opts.borderScale: 대상 모서리/가장자리 크기 배율 (Unity 화면 보더 시뮬레이션용)
// opts.fillCenter: false면 중앙 영역을 결과에서 제외
export function computeNineRegions(border, srcW, srcH, dstW, dstH, opts = {}) {
  const borderScale = opts.borderScale ?? 1;
  const fillCenter = opts.fillCenter ?? true;
  const b = clampBorder(border, srcW, srcH);

  const sbLeft = b.left * borderScale;
  const sbRight = b.right * borderScale;
  const sbTop = b.top * borderScale;
  const sbBottom = b.bottom * borderScale;

  const scaleX = sbLeft + sbRight > 0 ? Math.min(1, dstW / (sbLeft + sbRight)) : 1;
  const scaleY = sbTop + sbBottom > 0 ? Math.min(1, dstH / (sbTop + sbBottom)) : 1;

  const dLeft = sbLeft * scaleX;
  const dRight = sbRight * scaleX;
  const dTop = sbTop * scaleY;
  const dBottom = sbBottom * scaleY;

  const sx = [0, b.left, srcW - b.right];
  const sw = [b.left, srcW - b.left - b.right, b.right];
  const sy = [0, b.top, srcH - b.bottom];
  const sh = [b.top, srcH - b.top - b.bottom, b.bottom];

  const dx = [0, dLeft, dstW - dRight];
  const dw = [dLeft, Math.max(0, dstW - dLeft - dRight), dRight];
  const dy = [0, dTop, dstH - dBottom];
  const dh = [dTop, Math.max(0, dstH - dTop - dBottom), dBottom];

  const regions = [];
  for (let row = 0; row < 3; row++) {
    for (let col = 0; col < 3; col++) {
      if (!fillCenter && row === 1 && col === 1) continue;
      regions.push({
        sx: sx[col], sy: sy[row], sw: sw[col], sh: sh[row],
        dx: dx[col], dy: dy[row], dw: dw[col], dh: dh[row]
      });
    }
  }
  return regions;
}

export function drawNineSlice(ctx, img, border, targetWidth, targetHeight, opts = {}) {
  const srcW = img.naturalWidth || img.width;
  const srcH = img.naturalHeight || img.height;
  const regions = computeNineRegions(border, srcW, srcH, targetWidth, targetHeight, opts);
  ctx.imageSmoothingEnabled = false;
  for (const r of regions) {
    if (r.sw <= 0 || r.sh <= 0 || r.dw <= 0 || r.dh <= 0) continue;
    ctx.drawImage(img, r.sx, r.sy, r.sw, r.sh, r.dx, r.dy, r.dw, r.dh);
  }
}

// Unity UI Image(Sliced) 화면 보더 두께: border_px * canvasRefPPU / (spritePPU * multiplier)
export function effectiveBorder(border, spritePPU, multiplier, canvasRefPPU = 100) {
  const scale = canvasRefPPU / (spritePPU * multiplier);
  return {
    left: border.left * scale,
    right: border.right * scale,
    top: border.top * scale,
    bottom: border.bottom * scale,
    scale
  };
}
