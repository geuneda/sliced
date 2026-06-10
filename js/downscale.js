// 다운스케일 모듈. 계산 함수는 DOM 의존 없음 (node에서도 동작),
// downscaleImage만 canvas를 사용하므로 브라우저 전용.

// 단계적 축소 계획. 절반씩 줄이다가 마지막 단계만 임의 비율로 목표 크기에 맞춘다.
// 반환: { steps: [{w,h}...], scaleX, scaleY } (steps는 각 단계의 결과 크기, 마지막이 목표 크기)
export function computeDownscalePlan(origW, origH, targetW, targetH) {
  const steps = [];
  let w = origW;
  let h = origH;
  while (Math.floor(w / 2) >= targetW && Math.floor(h / 2) >= targetH) {
    w = Math.floor(w / 2);
    h = Math.floor(h / 2);
    steps.push({ w, h });
  }
  if (steps.length === 0 || w !== targetW || h !== targetH) {
    steps.push({ w: targetW, h: targetH });
  }
  return {
    steps,
    scaleX: origW === 0 ? 0 : targetW / origW,
    scaleY: origH === 0 ? 0 : targetH / origH,
  };
}

function scaleSide(value, scale) {
  if (value === 0) return 0;
  return Math.max(1, Math.round(value * scale));
}

// 보더 환산: round(border * scale), 원본이 0이 아니면 최소 1 보장
export function scaleBorderForDownscale(border, scaleX, scaleY) {
  return {
    left: scaleSide(border.left, scaleX),
    right: scaleSide(border.right, scaleX),
    top: scaleSide(border.top, scaleY),
    bottom: scaleSide(border.bottom, scaleY),
  };
}

// 권장 Pixels Per Unit Multiplier = smallW / origW (= 1/k), 소수 4자리 반올림
export function recommendedMultiplier(origW, smallW) {
  if (origW === 0) return 1;
  return Math.round((smallW / origW) * 10000) / 10000;
}

function makeCanvas(w, h) {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  return canvas;
}

// source(HTMLImageElement 또는 Canvas)를 targetW x targetH 캔버스로 축소해 반환.
// method 'smooth': 절반씩 단계적 축소 + 고품질 리샘플 (기본)
// method 'nearest': 스무딩 없이 한 번에 축소 (픽셀아트용)
export function downscaleImage(source, targetW, targetH, opts = {}) {
  const { method = 'smooth' } = opts;
  const srcW = source.naturalWidth || source.width;
  const srcH = source.naturalHeight || source.height;

  if (method === 'nearest') {
    const canvas = makeCanvas(targetW, targetH);
    const ctx = canvas.getContext('2d');
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(source, 0, 0, srcW, srcH, 0, 0, targetW, targetH);
    return canvas;
  }

  const { steps } = computeDownscalePlan(srcW, srcH, targetW, targetH);
  let current = source;
  let currentW = srcW;
  let currentH = srcH;
  let canvas = null;
  for (const step of steps) {
    canvas = makeCanvas(step.w, step.h);
    const ctx = canvas.getContext('2d');
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(current, 0, 0, currentW, currentH, 0, 0, step.w, step.h);
    current = canvas;
    currentW = step.w;
    currentH = step.h;
  }
  return canvas;
}
