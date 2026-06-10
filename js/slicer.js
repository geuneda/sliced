// 슬라이스 계산 모듈. DOM 의존 없음 (node에서도 동작).

let _idCounter = 0;

function nextId() {
  _idCounter += 1;
  return 'rect_' + Date.now().toString(36) + '_' + _idCounter;
}

function clampRect(rect, imageWidth, imageHeight) {
  const x = Math.max(0, rect.x);
  const y = Math.max(0, rect.y);
  const right = Math.min(imageWidth, rect.x + rect.w);
  const bottom = Math.min(imageHeight, rect.y + rect.h);
  return { ...rect, x, y, w: right - x, h: bottom - y };
}

function rectGap(a, b) {
  const gapX = Math.max(a.x - (b.x + b.w), b.x - (a.x + a.w));
  const gapY = Math.max(a.y - (b.y + b.h), b.y - (a.y + a.h));
  return Math.max(gapX, gapY);
}

function mergeBoxes(boxes, mergeDistance) {
  // x 오름차순 정렬 후 스윕. rectGap이 max(gapX, gapY)이므로
  // gapX만으로 mergeDistance 초과가 확정되면 이후 j는 모두 검사 불필요(break).
  // 병합 시 box.x는 줄지 않으므로(current[j].x >= box.x) next도 x 정렬이 유지된다.
  let current = [...boxes].sort((a, b) => a.x - b.x);
  let merged = true;
  while (merged) {
    merged = false;
    const next = [];
    const used = new Array(current.length).fill(false);
    for (let i = 0; i < current.length; i++) {
      if (used[i]) continue;
      let box = current[i];
      for (let j = i + 1; j < current.length; j++) {
        if (current[j].x - (box.x + box.w) > mergeDistance) break;
        if (used[j]) continue;
        if (rectGap(box, current[j]) <= mergeDistance) {
          const other = current[j];
          const x = Math.min(box.x, other.x);
          const y = Math.min(box.y, other.y);
          const w = Math.max(box.x + box.w, other.x + other.w) - x;
          const h = Math.max(box.y + box.h, other.y + other.h) - y;
          box = { x, y, w, h };
          used[j] = true;
          merged = true;
        }
      }
      next.push(box);
    }
    current = next;
  }
  return current;
}

function sortAndName(boxes) {
  const sorted = [...boxes].sort((a, b) => (a.y - b.y) || (a.x - b.x));
  return sorted.map((box, i) => ({
    id: nextId(),
    name: 'sprite_' + i,
    x: box.x,
    y: box.y,
    w: box.w,
    h: box.h,
  }));
}

export function autoSliceAlpha(imageData, opts = {}) {
  const {
    alphaThreshold = 1,
    minWidth = 4,
    minHeight = 4,
    mergeDistance = 0,
    padding = 0,
  } = opts;

  const { width, height, data } = imageData;
  const labels = new Int32Array(width * height); // 0 = 미방문
  const queue = new Int32Array(width * height);
  const boxes = [];
  let nextLabel = 1;

  for (let sy = 0; sy < height; sy++) {
    for (let sx = 0; sx < width; sx++) {
      const startIdx = sy * width + sx;
      if (labels[startIdx] !== 0) continue;
      if (data[startIdx * 4 + 3] <= alphaThreshold) {
        labels[startIdx] = -1;
        continue;
      }

      let minX = sx, maxX = sx, minY = sy, maxY = sy;
      let head = 0;
      let tail = 0;
      queue[tail++] = startIdx;
      labels[startIdx] = nextLabel;

      while (head < tail) {
        const idx = queue[head++];
        const px = idx % width;
        const py = (idx / width) | 0;
        if (px < minX) minX = px;
        if (px > maxX) maxX = px;
        if (py < minY) minY = py;
        if (py > maxY) maxY = py;

        for (let dy = -1; dy <= 1; dy++) {
          const ny = py + dy;
          if (ny < 0 || ny >= height) continue;
          for (let dx = -1; dx <= 1; dx++) {
            if (dx === 0 && dy === 0) continue;
            const nx = px + dx;
            if (nx < 0 || nx >= width) continue;
            const nIdx = ny * width + nx;
            if (labels[nIdx] !== 0) continue;
            if (data[nIdx * 4 + 3] <= alphaThreshold) {
              labels[nIdx] = -1;
              continue;
            }
            labels[nIdx] = nextLabel;
            queue[tail++] = nIdx;
          }
        }
      }

      boxes.push({ x: minX, y: minY, w: maxX - minX + 1, h: maxY - minY + 1 });
      nextLabel += 1;
    }
  }

  const merged = mergeBoxes(boxes, mergeDistance);
  const padded = merged.map((box) =>
    clampRect(
      { x: box.x - padding, y: box.y - padding, w: box.w + padding * 2, h: box.h + padding * 2 },
      width,
      height
    )
  );
  const filtered = padded.filter((box) => box.w >= minWidth && box.h >= minHeight);
  return sortAndName(filtered);
}

function isCellEmpty(imageData, x, y, w, h) {
  const { width, data } = imageData;
  for (let py = y; py < y + h; py++) {
    let idx = (py * width + x) * 4 + 3;
    for (let px = 0; px < w; px++) {
      if (data[idx] > 0) return false;
      idx += 4;
    }
  }
  return true;
}

export function autoSliceGrid(imageWidth, imageHeight, opts = {}, imageData = null) {
  const {
    mode = 'cellSize',
    cellWidth,
    cellHeight,
    columns,
    rows,
    offsetX = 0,
    offsetY = 0,
    paddingX = 0,
    paddingY = 0,
    trimEmpty = false,
  } = opts;

  let cw;
  let ch;
  if (mode === 'cellCount') {
    const availW = imageWidth - offsetX - Math.max(0, columns - 1) * paddingX;
    const availH = imageHeight - offsetY - Math.max(0, rows - 1) * paddingY;
    cw = Math.floor(availW / columns);
    ch = Math.floor(availH / rows);
  } else {
    cw = cellWidth;
    ch = cellHeight;
  }
  if (!Number.isFinite(cw) || !Number.isFinite(ch) || cw < 1 || ch < 1) return [];

  const maxCols = mode === 'cellCount' ? columns : Infinity;
  const maxRows = mode === 'cellCount' ? rows : Infinity;

  const boxes = [];
  for (let row = 0; row < maxRows; row++) {
    const y = offsetY + row * (ch + paddingY);
    if (y + ch > imageHeight) break;
    for (let col = 0; col < maxCols; col++) {
      const x = offsetX + col * (cw + paddingX);
      if (x + cw > imageWidth) break;
      if (trimEmpty && imageData && isCellEmpty(imageData, x, y, cw, ch)) continue;
      boxes.push({ x, y, w: cw, h: ch });
    }
  }
  return sortAndName(boxes);
}
