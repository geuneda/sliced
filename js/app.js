// 앱 통합 모듈: 파일 로드, 슬라이스 실행, 에디터/목록/내보내기 연결.

import { autoSliceAlpha, autoSliceGrid } from './slicer.js';
import { SliceEditor } from './editor.js';
import {
  toUnityRect,
  buildJsonExport,
  buildUnityEditorScript,
  buildNineSliceJson,
  buildNineSliceEditorScript,
  downloadText,
  downloadCanvasPng,
  downloadSpritePngs,
} from './exporter.js';
import { detectBorders, clampBorder, drawNineSlice, effectiveBorder } from './nineslice.js';
import {
  downscaleImage,
  computeDownscalePlan,
  scaleBorderForDownscale,
  recommendedMultiplier,
} from './downscale.js';

const $ = (id) => document.getElementById(id);

const canvas = $('canvas');
const dropZone = $('drop-zone');
const fileInput = $('file-input');
const spriteList = $('sprite-list');
const unityInfo = $('unity-info');
const previewCanvas = $('preview-canvas');
const imageInfo = $('image-info');
const statusBar = $('status-bar');

const editor = new SliceEditor(canvas);

let currentImg = null;
let currentImageData = null;
let rects = [];
let selectedId = null;
let mode = 'auto';
let border = null;

// 다운스케일 상태: 원본 이미지와 작업 이미지(currentImg)를 분리 보관.
// downscaleState가 null이면 원본을 그대로 사용 중.
let originalImg = null;
let downscaleState = null; // { canvas, img, width, height, scaleX, scaleY, k }
let savedOriginalBorder = null; // 축소 직전 원본 좌표계 보더 (되돌리기용)

function setStatus(text) {
  statusBar.textContent = text;
}

function intValue(id, fallback) {
  const v = parseInt($(id).value, 10);
  return Number.isFinite(v) ? v : fallback;
}

function floatValue(id, fallback) {
  const v = parseFloat($(id).value);
  return Number.isFinite(v) ? v : fallback;
}

function getTextureName() {
  const name = $('texture-name').value.trim();
  return name || 'texture';
}

// ---------- 이미지 로드 ----------

function getImageData() {
  if (!currentImg) return null;
  if (!currentImageData) {
    const c = document.createElement('canvas');
    c.width = currentImg.naturalWidth;
    c.height = currentImg.naturalHeight;
    const ctx = c.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(currentImg, 0, 0);
    currentImageData = ctx.getImageData(0, 0, c.width, c.height);
  }
  return currentImageData;
}

function onImageReady(img, fileName) {
  const wasDownscaled = !!downscaleState;
  originalImg = img;
  downscaleState = null;
  savedOriginalBorder = null;
  currentImg = img;
  currentImageData = null;
  rects = [];
  selectedId = null;
  editor.setImage(img);
  detectAndApplyBorder();
  if (wasDownscaled) setMultiplier(1);
  updateDownscaleUI();
  updateCustomHeightLabel();
  dropZone.classList.add('has-image');
  imageInfo.textContent = `${fileName ? fileName + ' - ' : ''}${img.naturalWidth} x ${img.naturalHeight} px`;
  if (fileName) {
    const base = fileName.replace(/\.[^.]+$/, '');
    if (base) $('texture-name').value = base;
  }
  renderList();
  renderUnityInfo();
  renderPreview();
  setStatus('이미지를 불러왔습니다. 자동 또는 그리드 슬라이스를 실행하세요.');
}

function loadImageBlob(blob, fileName) {
  const url = URL.createObjectURL(blob);
  const img = new Image();
  img.onload = () => {
    URL.revokeObjectURL(url);
    onImageReady(img, fileName);
  };
  img.onerror = () => {
    URL.revokeObjectURL(url);
    setStatus('이미지를 불러오지 못했습니다.');
  };
  img.src = url;
}

fileInput.addEventListener('change', () => {
  const file = fileInput.files && fileInput.files[0];
  if (file) loadImageBlob(file, file.name);
  fileInput.value = '';
});

dropZone.addEventListener('dragover', (e) => {
  e.preventDefault();
  dropZone.classList.add('drag-over');
});

dropZone.addEventListener('dragleave', () => {
  dropZone.classList.remove('drag-over');
});

dropZone.addEventListener('drop', (e) => {
  e.preventDefault();
  dropZone.classList.remove('drag-over');
  const file = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
  if (file && file.type.startsWith('image/')) {
    loadImageBlob(file, file.name);
  } else {
    setStatus('이미지 파일만 사용할 수 있습니다.');
  }
});

document.addEventListener('paste', (e) => {
  const items = e.clipboardData && e.clipboardData.items;
  if (!items) return;
  for (const item of items) {
    if (item.type.startsWith('image/')) {
      const blob = item.getAsFile();
      if (blob) {
        e.preventDefault();
        loadImageBlob(blob, null);
      }
      return;
    }
  }
});

// ---------- 모드 탭 ----------

function setMode(next) {
  mode = next;
  $('mode-auto').classList.toggle('active', mode === 'auto');
  $('mode-grid').classList.toggle('active', mode === 'grid');
  $('mode-nine').classList.toggle('active', mode === 'nine');
  $('panel-auto').classList.toggle('hidden', mode !== 'auto');
  $('panel-grid').classList.toggle('hidden', mode !== 'grid');
  $('panel-nine').classList.toggle('hidden', mode !== 'nine');
  editor.setMode(mode === 'nine' ? 'border' : 'rects');
  $('btn-export-png').disabled = mode === 'nine';
  $('preview-size-label').classList.toggle('hidden', mode !== 'nine');
  $('preview-resize-handle').classList.toggle('hidden', mode !== 'nine');
  renderUnityInfo();
  renderPreview();
}

$('mode-auto').addEventListener('click', () => setMode('auto'));
$('mode-grid').addEventListener('click', () => setMode('grid'));
$('mode-nine').addEventListener('click', () => setMode('nine'));

// ---------- 슬라이스 실행 ----------

function applyRects(newRects, label) {
  rects = newRects;
  editor.setRects(rects);
  editor.selectRect(null);
  selectedId = null;
  renderList();
  renderUnityInfo();
  renderPreview();
  setStatus(`${label}: ${rects.length}개 스프라이트가 생성되었습니다.`);
}

$('btn-auto-slice').addEventListener('click', () => {
  if (!currentImg) {
    setStatus('먼저 이미지를 불러오세요.');
    return;
  }
  const minSize = intValue('min-size', 4);
  const result = autoSliceAlpha(getImageData(), {
    alphaThreshold: intValue('alpha-threshold', 1),
    minWidth: minSize,
    minHeight: minSize,
    mergeDistance: intValue('merge-distance', 0),
    padding: intValue('padding', 0),
  });
  applyRects(result, '자동 슬라이스');
});

$('btn-grid-slice').addEventListener('click', () => {
  if (!currentImg) {
    setStatus('먼저 이미지를 불러오세요.');
    return;
  }
  const trimEmpty = $('grid-trim-empty').checked;
  const result = autoSliceGrid(
    currentImg.naturalWidth,
    currentImg.naturalHeight,
    {
      mode: $('grid-mode').value,
      cellWidth: intValue('cell-width', 32),
      cellHeight: intValue('cell-height', 32),
      columns: intValue('grid-cols', 4),
      rows: intValue('grid-rows', 4),
      offsetX: intValue('grid-offset-x', 0),
      offsetY: intValue('grid-offset-y', 0),
      paddingX: intValue('grid-padding-x', 0),
      paddingY: intValue('grid-padding-y', 0),
      trimEmpty,
    },
    trimEmpty ? getImageData() : null
  );
  applyRects(result, '그리드 슬라이스');
});

// ---------- 에디터 이벤트 ----------

editor.on('change', (next) => {
  rects = next;
  renderList();
  renderUnityInfo();
  renderPreview();
  setStatus(`스프라이트 ${rects.length}개`);
});

editor.on('select', (id) => {
  selectedId = id;
  syncListSelection();
  renderUnityInfo();
  renderPreview();
});

// ---------- 9-슬라이스 보더 ----------

const BORDER_KEYS = ['left', 'right', 'top', 'bottom'];

function syncBorderInputs() {
  if (!border) return;
  for (const key of BORDER_KEYS) {
    $('border-' + key).value = border[key];
  }
}

function applyBorder(next) {
  if (!currentImg) return;
  border = clampBorder(next, currentImg.naturalWidth, currentImg.naturalHeight);
  editor.setBorder(border);
  syncBorderInputs();
  renderUnityInfo();
  renderPreview();
}

function detectAndApplyBorder() {
  if (!currentImg) return;
  const detected = detectBorders(getImageData(), {
    tolerance: intValue('detect-tolerance', 8),
  });
  applyBorder(detected);
}

for (const key of BORDER_KEYS) {
  $('border-' + key).addEventListener('change', () => {
    if (!currentImg || !border) return;
    applyBorder({ ...border, [key]: intValue('border-' + key, border[key]) });
  });
}

$('btn-detect-border').addEventListener('click', () => {
  if (!currentImg) {
    setStatus('먼저 이미지를 불러오세요.');
    return;
  }
  detectAndApplyBorder();
  setStatus(
    `보더 자동 감지: L ${border.left}, R ${border.right}, T ${border.top}, B ${border.bottom}`
  );
});

editor.on('borderchange', (next) => {
  border = next;
  syncBorderInputs();
  renderUnityInfo();
  renderPreview();
});

// ---------- 다운스케일 ----------

function setMultiplier(value) {
  $('ppu-multiplier').value = value;
  $('ppu-multiplier-range').value = value;
  if (mode === 'nine') renderPreview();
}

function canvasToImage(canvas) {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (!blob) {
        reject(new Error('이미지 변환에 실패했습니다.'));
        return;
      }
      const url = URL.createObjectURL(blob);
      const img = new Image();
      img.onload = () => {
        URL.revokeObjectURL(url);
        resolve(img);
      };
      img.onerror = () => {
        URL.revokeObjectURL(url);
        reject(new Error('이미지 변환에 실패했습니다.'));
      };
      img.src = url;
    }, 'image/png');
  });
}

function setWorkingImage(img) {
  currentImg = img;
  currentImageData = null;
  rects = [];
  selectedId = null;
  editor.setImage(img);
  renderList();
}

function fmtScale(k) {
  return Number.isInteger(k) ? String(k) : String(Math.round(k * 100) / 100);
}

function updateDownscaleUI() {
  const info = $('downscale-info');
  const active = !!downscaleState;
  $('btn-scale-revert').disabled = !active;
  $('btn-export-small-png').disabled = !active;
  if (!active || !originalImg) {
    info.textContent = '원본 크기 사용 중';
    return;
  }
  const origW = originalImg.naturalWidth;
  const origH = originalImg.naturalHeight;
  const { width, height, k } = downscaleState;
  const saved = (1 - (width * height) / (origW * origH)) * 100;
  info.textContent =
    `원본 ${origW}x${origH} → ${width}x${height} ` +
    `(1/${fmtScale(k)}, 메모리 ${Math.round(saved * 10) / 10}% 절감)`;
}

function customHeightFor(targetW) {
  return Math.max(
    1,
    Math.round(originalImg.naturalHeight * (targetW / originalImg.naturalWidth))
  );
}

function updateCustomHeightLabel() {
  const label = $('downscale-height-label');
  const w = intValue('downscale-width', 0);
  if (!originalImg || w < 1) {
    label.textContent = '';
    return;
  }
  label.textContent = `(높이 ${customHeightFor(w)} 자동)`;
}

async function applyDownscale(targetW, targetH) {
  if (!originalImg) {
    setStatus('먼저 이미지를 불러오세요.');
    return;
  }
  const origW = originalImg.naturalWidth;
  const origH = originalImg.naturalHeight;
  if (targetW < 1 || targetH < 1 || targetW >= origW || targetH >= origH) {
    setStatus('원본보다 작은 크기만 적용할 수 있습니다.');
    return;
  }
  // 항상 원본 기준으로 재축소 (누적 축소 금지). 보더는 최초 축소 시점의 원본 보더를 보관.
  if (!downscaleState) {
    savedOriginalBorder = border ? { ...border } : null;
  }
  const method = $('downscale-nearest').checked ? 'nearest' : 'smooth';
  const plan = computeDownscalePlan(origW, origH, targetW, targetH);
  const smallCanvas = downscaleImage(originalImg, targetW, targetH, { method });
  let img;
  try {
    img = await canvasToImage(smallCanvas);
  } catch (err) {
    setStatus(`다운스케일 실패: ${err.message}`);
    return;
  }
  downscaleState = {
    canvas: smallCanvas,
    img,
    width: targetW,
    height: targetH,
    scaleX: plan.scaleX,
    scaleY: plan.scaleY,
    k: origW / targetW,
  };
  setWorkingImage(img);
  if (savedOriginalBorder) {
    applyBorder(scaleBorderForDownscale(savedOriginalBorder, plan.scaleX, plan.scaleY));
  } else {
    detectAndApplyBorder();
  }
  setMultiplier(recommendedMultiplier(origW, targetW));
  setStretch(origW, origH);
  updateDownscaleUI();
  renderUnityInfo();
  renderPreview();
  setStatus(`다운스케일 적용: ${origW}x${origH} → ${targetW}x${targetH}`);
}

function revertDownscale() {
  if (!downscaleState || !originalImg) return;
  downscaleState = null;
  setWorkingImage(originalImg);
  if (savedOriginalBorder) {
    applyBorder({ ...savedOriginalBorder });
  } else {
    detectAndApplyBorder();
  }
  savedOriginalBorder = null;
  setMultiplier(1);
  updateDownscaleUI();
  renderUnityInfo();
  renderPreview();
  setStatus('원본 이미지로 되돌렸습니다.');
}

function applyDownscalePreset(divisor) {
  if (!originalImg) {
    setStatus('먼저 이미지를 불러오세요.');
    return;
  }
  const targetW = Math.max(1, Math.round(originalImg.naturalWidth / divisor));
  const targetH = Math.max(1, Math.round(originalImg.naturalHeight / divisor));
  applyDownscale(targetW, targetH);
}

$('btn-scale-half').addEventListener('click', () => applyDownscalePreset(2));
$('btn-scale-quarter').addEventListener('click', () => applyDownscalePreset(4));
$('btn-scale-eighth').addEventListener('click', () => applyDownscalePreset(8));

$('downscale-width').addEventListener('input', updateCustomHeightLabel);

$('btn-scale-custom').addEventListener('click', () => {
  if (!originalImg) {
    setStatus('먼저 이미지를 불러오세요.');
    return;
  }
  const targetW = intValue('downscale-width', 0);
  if (targetW < 1) {
    setStatus('커스텀 너비를 입력하세요.');
    return;
  }
  applyDownscale(targetW, customHeightFor(targetW));
});

$('btn-scale-revert').addEventListener('click', revertDownscale);

$('btn-export-small-png').addEventListener('click', async () => {
  if (!downscaleState) return;
  const { canvas: smallCanvas, width, height } = downscaleState;
  try {
    await downloadCanvasPng(smallCanvas, `${getTextureName()}_${width}x${height}.png`);
    setStatus('축소 PNG를 내보냈습니다.');
  } catch (err) {
    setStatus(`축소 PNG 내보내기 실패: ${err.message}`);
  }
});

// ---------- 늘림 크기 / Unity 화면 시뮬레이션 ----------

const STRETCH_MIN = 8;
const STRETCH_MAX = 4096;

let stretch = { w: 200, h: 200 };

function clampStretch(v) {
  return Math.min(STRETCH_MAX, Math.max(STRETCH_MIN, Math.round(v)));
}

function syncStretchControls() {
  const wSlider = $('stretch-width');
  const hSlider = $('stretch-height');
  wSlider.value = Math.min(stretch.w, Number(wSlider.max));
  hSlider.value = Math.min(stretch.h, Number(hSlider.max));
  $('stretch-width-value').textContent = stretch.w;
  $('stretch-height-value').textContent = stretch.h;
}

function setStretch(w, h) {
  stretch = { w: clampStretch(w), h: clampStretch(h) };
  syncStretchControls();
  if (mode === 'nine') renderPreview();
}

$('stretch-width').addEventListener('input', () => {
  setStretch(intValue('stretch-width', stretch.w), stretch.h);
});

$('stretch-height').addEventListener('input', () => {
  setStretch(stretch.w, intValue('stretch-height', stretch.h));
});

$('btn-reset-stretch').addEventListener('click', () => {
  if (!currentImg) {
    setStatus('먼저 이미지를 불러오세요.');
    return;
  }
  const ref = downscaleState && originalImg ? originalImg : currentImg;
  setStretch(ref.naturalWidth, ref.naturalHeight);
});

function getSimOptions() {
  return {
    pixelsPerUnit: floatValue('pixels-per-unit', 100),
    ppuMultiplier: floatValue('ppu-multiplier', 1),
    canvasRefPPU: floatValue('canvas-ref-ppu', 100),
  };
}

function getNineExportOptions() {
  const opts = getSimOptions();
  if (!downscaleState || !originalImg) return opts;
  const k = downscaleState.k;
  return {
    ...opts,
    sourceTexture: {
      originalWidth: originalImg.naturalWidth,
      originalHeight: originalImg.naturalHeight,
      scaledWidth: downscaleState.width,
      scaledHeight: downscaleState.height,
      scaleFactor: Number.isInteger(k) ? k : Math.round(k * 100) / 100,
    },
  };
}

$('ppu-multiplier-range').addEventListener('input', () => {
  $('ppu-multiplier').value = $('ppu-multiplier-range').value;
  if (mode === 'nine') renderPreview();
});

$('ppu-multiplier').addEventListener('input', () => {
  $('ppu-multiplier-range').value = $('ppu-multiplier').value;
  if (mode === 'nine') renderPreview();
});

for (const id of ['canvas-ref-ppu', 'pixels-per-unit']) {
  $(id).addEventListener('input', () => {
    if (mode === 'nine') renderPreview();
  });
}

for (const id of ['fill-center', 'show-original']) {
  $(id).addEventListener('change', () => {
    if (mode === 'nine') renderPreview();
  });
}

// 우하단 핸들 드래그로 늘림 크기 조정 (슬라이더 max 초과 허용)
const resizeHandle = $('preview-resize-handle');
let resizeDrag = null;

resizeHandle.addEventListener('pointerdown', (e) => {
  if (mode !== 'nine') return;
  e.preventDefault();
  resizeHandle.setPointerCapture(e.pointerId);
  const scale =
    previewCanvas.clientWidth > 0 ? previewCanvas.width / previewCanvas.clientWidth : 1;
  resizeDrag = { x: e.clientX, y: e.clientY, w: stretch.w, h: stretch.h, scale };
});

resizeHandle.addEventListener('pointermove', (e) => {
  if (!resizeDrag) return;
  const dw = (e.clientX - resizeDrag.x) * resizeDrag.scale;
  const dh = (e.clientY - resizeDrag.y) * resizeDrag.scale;
  setStretch(resizeDrag.w + dw, resizeDrag.h + dh);
});

const endResizeDrag = () => {
  resizeDrag = null;
};
resizeHandle.addEventListener('pointerup', endResizeDrag);
resizeHandle.addEventListener('pointercancel', endResizeDrag);

// ---------- 스프라이트 목록 ----------

function commitRename(rect, newName) {
  const name = newName.trim();
  if (name && name !== rect.name) {
    rects = rects.map((r) => (r.id === rect.id ? { ...r, name } : r));
    editor.setRects(rects);
  }
  renderList();
  renderUnityInfo();
}

function startRename(item, rect) {
  const nameEl = item.querySelector('.sprite-name');
  if (!nameEl) return;
  const input = document.createElement('input');
  input.type = 'text';
  input.value = rect.name;
  input.spellcheck = false;
  nameEl.replaceWith(input);
  input.focus();
  input.select();
  let done = false;
  const finish = (commit) => {
    if (done) return;
    done = true;
    commitRename(rect, commit ? input.value : rect.name);
  };
  input.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Enter') finish(true);
    else if (e.key === 'Escape') finish(false);
  });
  input.addEventListener('blur', () => finish(true));
  input.addEventListener('click', (e) => e.stopPropagation());
}

function renderList() {
  spriteList.textContent = '';
  for (const rect of rects) {
    const item = document.createElement('div');
    item.className = 'sprite-item' + (rect.id === selectedId ? ' selected' : '');
    item.dataset.id = rect.id;

    const nameEl = document.createElement('span');
    nameEl.className = 'sprite-name';
    nameEl.textContent = rect.name;
    nameEl.title = '더블클릭하여 이름 변경';

    const sizeEl = document.createElement('span');
    sizeEl.className = 'sprite-size';
    sizeEl.textContent = `${rect.w}x${rect.h}`;

    item.appendChild(nameEl);
    item.appendChild(sizeEl);

    item.addEventListener('click', () => {
      editor.selectRect(rect.id);
      selectedId = rect.id;
      syncListSelection();
      renderUnityInfo();
      renderPreview();
    });
    nameEl.addEventListener('dblclick', (e) => {
      e.stopPropagation();
      startRename(item, rect);
    });

    spriteList.appendChild(item);
  }
}

function syncListSelection() {
  for (const item of spriteList.children) {
    item.classList.toggle('selected', item.dataset.id === selectedId);
  }
  const sel = spriteList.querySelector('.sprite-item.selected');
  if (sel) sel.scrollIntoView({ block: 'nearest' });
}

// ---------- 선택 정보 / 미리보기 ----------

function selectedRect() {
  return rects.find((r) => r.id === selectedId) || null;
}

function renderUnityInfo() {
  if (mode === 'nine') {
    if (!currentImg || !border) {
      unityInfo.textContent = '이미지를 불러오면 보더 정보가 표시됩니다.';
      return;
    }
    unityInfo.textContent =
      `보더 (px): left ${border.left}, right ${border.right}, top ${border.top}, bottom ${border.bottom}\n` +
      `Unity Border 입력값 (L/B/R/T): ${border.left}, ${border.bottom}, ${border.right}, ${border.top}\n` +
      `spriteBorder = Vector4(${border.left}, ${border.bottom}, ${border.right}, ${border.top})`;
    return;
  }
  const rect = selectedRect();
  if (!rect || !currentImg) {
    unityInfo.textContent = '선택된 스프라이트 없음';
    return;
  }
  const u = toUnityRect(rect, currentImg.naturalHeight);
  unityInfo.textContent =
    `이름: ${rect.name}\n` +
    `에디터 좌표 (좌상단 원점): x ${rect.x}, y ${rect.y}, w ${rect.w}, h ${rect.h}\n` +
    `Unity Rect (좌하단 원점): x ${u.x}, y ${u.y}, width ${u.width}, height ${u.height}`;
}

function fmt1(n) {
  return String(Math.round(n * 10) / 10);
}

function currentEffectiveBorder() {
  if (!border) return null;
  const { pixelsPerUnit, ppuMultiplier, canvasRefPPU } = getSimOptions();
  const eff = effectiveBorder(border, pixelsPerUnit, ppuMultiplier, canvasRefPPU);
  if (!Number.isFinite(eff.scale) || eff.scale <= 0) return null;
  return eff;
}

function renderEffectiveBorderInfo(eff) {
  const info = $('effective-border-info');
  if (!currentImg || !border) {
    info.textContent = '이미지를 불러오면 화면 보더가 표시됩니다.';
    return;
  }
  if (!eff) {
    info.textContent = 'PPU / Multiplier 값을 확인하세요.';
    return;
  }
  info.textContent =
    `borderScale: ${fmt1(eff.scale)}\n` +
    `화면 보더 L ${border.left} → ${fmt1(eff.left)}px\n` +
    `화면 보더 R ${border.right} → ${fmt1(eff.right)}px\n` +
    `화면 보더 T ${border.top} → ${fmt1(eff.top)}px\n` +
    `화면 보더 B ${border.bottom} → ${fmt1(eff.bottom)}px`;
}

function renderNinePreview() {
  const eff = currentEffectiveBorder();
  renderEffectiveBorderInfo(eff);
  $('preview-size-label').textContent = `${stretch.w} x ${stretch.h} px`;

  const w = stretch.w;
  const h = stretch.h;
  const showOriginal = $('show-original').checked && !!currentImg;
  // 축소 상태에서는 비교용 원본으로 축소 전 이미지를 사용한다.
  const compareImg = downscaleState && originalImg ? originalImg : currentImg;
  const srcW = compareImg ? compareImg.naturalWidth : 0;
  const srcH = compareImg ? compareImg.naturalHeight : 0;
  const labelH = showOriginal ? 16 : 0;
  const gap = showOriginal ? 16 : 0;
  const canvasW = showOriginal ? srcW + gap + w : w;
  const canvasH = labelH + (showOriginal ? Math.max(srcH, h) : h);

  if (previewCanvas.width !== canvasW) previewCanvas.width = canvasW;
  if (previewCanvas.height !== canvasH) previewCanvas.height = canvasH;
  const ctx = previewCanvas.getContext('2d');
  ctx.clearRect(0, 0, canvasW, canvasH);
  if (!currentImg || !border) return;

  const opts = {
    borderScale: eff ? eff.scale : 1,
    fillCenter: $('fill-center').checked,
  };

  let offsetX = 0;
  if (showOriginal) {
    ctx.fillStyle = '#d8dbe2';
    ctx.font = '11px sans-serif';
    ctx.fillText('원본', 0, 11);
    ctx.fillText('늘림', srcW + gap, 11);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(compareImg, 0, labelH);
    offsetX = srcW + gap;
  }

  ctx.save();
  ctx.translate(offsetX, labelH);
  drawNineSlice(ctx, currentImg, border, w, h, opts);
  ctx.restore();
}

function renderPreview() {
  if (mode === 'nine') {
    renderNinePreview();
    return;
  }
  if (previewCanvas.width !== 200) previewCanvas.width = 200;
  if (previewCanvas.height !== 200) previewCanvas.height = 200;
  const ctx = previewCanvas.getContext('2d');
  ctx.clearRect(0, 0, previewCanvas.width, previewCanvas.height);
  const rect = selectedRect();
  if (!rect || !currentImg || rect.w < 1 || rect.h < 1) return;
  const scale = Math.min(
    previewCanvas.width / rect.w,
    previewCanvas.height / rect.h,
    8
  );
  const dw = rect.w * scale;
  const dh = rect.h * scale;
  const dx = (previewCanvas.width - dw) / 2;
  const dy = (previewCanvas.height - dh) / 2;
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(currentImg, rect.x, rect.y, rect.w, rect.h, dx, dy, dw, dh);
}

// ---------- 내보내기 ----------

function requireRects() {
  if (!currentImg) {
    setStatus('먼저 이미지를 불러오세요.');
    return false;
  }
  if (rects.length === 0) {
    setStatus('내보낼 스프라이트가 없습니다. 슬라이스를 먼저 실행하세요.');
    return false;
  }
  return true;
}

function requireBorder() {
  if (!currentImg) {
    setStatus('먼저 이미지를 불러오세요.');
    return false;
  }
  if (!border) {
    setStatus('보더가 없습니다. 자동 감지를 실행하거나 값을 입력하세요.');
    return false;
  }
  return true;
}

$('btn-export-json').addEventListener('click', () => {
  if (mode === 'nine') {
    if (!requireBorder()) return;
    const nineName = getTextureName();
    const nineJson = buildNineSliceJson(
      border,
      currentImg.naturalWidth,
      currentImg.naturalHeight,
      nineName,
      getNineExportOptions()
    );
    downloadText(`${nineName}_9slice.json`, JSON.stringify(nineJson, null, 2));
    setStatus('9-슬라이스 JSON 파일을 내보냈습니다.');
    return;
  }
  if (!requireRects()) return;
  const name = getTextureName();
  const json = buildJsonExport(
    rects,
    currentImg.naturalWidth,
    currentImg.naturalHeight,
    name
  );
  downloadText(`${name}_slices.json`, JSON.stringify(json, null, 2));
  setStatus('JSON 파일을 내보냈습니다.');
});

$('btn-export-cs').addEventListener('click', () => {
  if (mode === 'nine') {
    if (!requireBorder()) return;
    const nineScript = buildNineSliceEditorScript(border, getTextureName(), getNineExportOptions());
    downloadText('SpriteSlicerApplyNineSlice.cs', nineScript);
    setStatus('9-슬라이스 에디터 스크립트(.cs)를 내보냈습니다. Assets/Editor/에 넣으세요.');
    return;
  }
  if (!requireRects()) return;
  const script = buildUnityEditorScript(
    rects,
    currentImg.naturalWidth,
    currentImg.naturalHeight,
    getTextureName(),
    {
      pixelsPerUnit: intValue('pixels-per-unit', 100),
      pivot: $('pivot-select').value,
    }
  );
  downloadText('SpriteSlicerApplySlices.cs', script);
  setStatus('Unity 에디터 스크립트(.cs)를 내보냈습니다. Assets/Editor/에 넣으세요.');
});

$('btn-export-png').addEventListener('click', async () => {
  if (mode === 'nine') return;
  if (!requireRects()) return;
  setStatus('PNG를 생성하는 중...');
  try {
    await downloadSpritePngs(currentImg, rects, getTextureName());
    setStatus('PNG 내보내기가 완료되었습니다.');
  } catch (err) {
    setStatus(`PNG 내보내기 실패: ${err.message}`);
  }
});

$('btn-clear').addEventListener('click', () => {
  if (rects.length === 0) return;
  applyRects([], '전체 삭제');
  setStatus('모든 스프라이트를 삭제했습니다.');
});

setMode('auto');
setStatus('이미지를 불러와 시작하세요');
