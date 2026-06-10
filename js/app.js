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
  downloadSpritePngs,
} from './exporter.js';
import { detectBorders, clampBorder, drawNineSlice } from './nineslice.js';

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

function setStatus(text) {
  statusBar.textContent = text;
}

function intValue(id, fallback) {
  const v = parseInt($(id).value, 10);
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
  currentImg = img;
  currentImageData = null;
  rects = [];
  selectedId = null;
  editor.setImage(img);
  detectAndApplyBorder();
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

function bindStretchSlider(id, valueId) {
  $(id).addEventListener('input', () => {
    $(valueId).textContent = $(id).value;
    if (mode === 'nine') renderPreview();
  });
}

bindStretchSlider('stretch-width', 'stretch-width-value');
bindStretchSlider('stretch-height', 'stretch-height-value');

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

function renderNinePreview() {
  const w = intValue('stretch-width', 200);
  const h = intValue('stretch-height', 200);
  if (previewCanvas.width !== w) previewCanvas.width = w;
  if (previewCanvas.height !== h) previewCanvas.height = h;
  const ctx = previewCanvas.getContext('2d');
  ctx.clearRect(0, 0, w, h);
  if (!currentImg || !border) return;
  drawNineSlice(ctx, currentImg, border, w, h);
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
      nineName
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
    const nineScript = buildNineSliceEditorScript(border, getTextureName(), {
      pixelsPerUnit: intValue('pixels-per-unit', 100),
    });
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
