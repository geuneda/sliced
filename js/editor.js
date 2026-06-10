const HANDLES = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'];
const HANDLE_DRAW = 7;
const HANDLE_HIT = 6;
const MIN_CREATE = 2;
const ZOOM_MIN = 0.05;
const ZOOM_MAX = 64;

const CURSORS = {
  nw: 'nwse-resize', se: 'nwse-resize',
  ne: 'nesw-resize', sw: 'nesw-resize',
  n: 'ns-resize', s: 'ns-resize',
  e: 'ew-resize', w: 'ew-resize',
};

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

function makeChecker() {
  const c = document.createElement('canvas');
  c.width = 16;
  c.height = 16;
  const g = c.getContext('2d');
  g.fillStyle = '#3a3a3a';
  g.fillRect(0, 0, 16, 16);
  g.fillStyle = '#4a4a4a';
  g.fillRect(0, 0, 8, 8);
  g.fillRect(8, 8, 8, 8);
  return c;
}

export class SliceEditor {
  constructor(canvas) {
    this._canvas = canvas;
    this._ctx = canvas.getContext('2d');
    this._img = null;
    this._rects = [];
    this._selectedId = null;
    this._zoom = 1;
    this._panX = 0;
    this._panY = 0;
    this._dpr = window.devicePixelRatio || 1;
    this._listeners = { change: [], select: [] };
    this._idSeq = 0;
    this._drag = null;
    this._draft = null;
    this._spaceDown = false;
    this._needsFit = false;
    this._pattern = this._ctx.createPattern(makeChecker(), 'repeat');

    canvas.tabIndex = 0;

    canvas.addEventListener('pointerdown', (e) => this._onPointerDown(e));
    canvas.addEventListener('pointermove', (e) => this._onPointerMove(e));
    canvas.addEventListener('pointerup', (e) => this._onPointerUp(e));
    canvas.addEventListener('pointercancel', (e) => this._onPointerUp(e));
    canvas.addEventListener('wheel', (e) => this._onWheel(e), { passive: false });
    canvas.addEventListener('keydown', (e) => this._onKeyDown(e));
    canvas.addEventListener('keyup', (e) => this._onKeyUp(e));
    canvas.addEventListener('blur', () => {
      this._spaceDown = false;
      this._updateCursorIdle(null);
    });

    const parent = canvas.parentElement;
    if (parent && typeof ResizeObserver !== 'undefined') {
      this._resizeObserver = new ResizeObserver(() => this._resize());
      this._resizeObserver.observe(parent);
    }
    window.addEventListener('resize', () => this._resize());
    this._resize();
  }

  setImage(img) {
    this._img = img;
    this._rects = [];
    this._selectedId = null;
    this._draft = null;
    this._drag = null;
    if (!this._fitToView()) this._needsFit = true;
    this._render();
  }

  setRects(rects) {
    this._rects = rects.map((r) => ({ ...r }));
    if (this._selectedId && !this._rects.some((r) => r.id === this._selectedId)) {
      this._selectedId = null;
      this._emit('select', null);
    }
    this._render();
  }

  getRects() {
    return this._rects.map((r) => ({ ...r }));
  }

  selectRect(id) {
    const next = id === undefined ? null : id;
    if (next === this._selectedId) return;
    this._selectedId = next;
    this._render();
    this._emit('select', this._selectedId);
  }

  on(event, cb) {
    if (this._listeners[event]) this._listeners[event].push(cb);
  }

  _emit(event, payload) {
    for (const cb of this._listeners[event]) cb(payload);
  }

  _emitChange() {
    this._emit('change', this.getRects());
  }

  _fitToView() {
    if (!this._img) return false;
    const cw = this._canvas.clientWidth;
    const ch = this._canvas.clientHeight;
    if (cw < 2 || ch < 2) return false;
    const fit = Math.min(cw / this._img.naturalWidth, ch / this._img.naturalHeight) * 0.92;
    this._zoom = clamp(fit, ZOOM_MIN, ZOOM_MAX);
    this._panX = (cw - this._img.naturalWidth * this._zoom) / 2;
    this._panY = (ch - this._img.naturalHeight * this._zoom) / 2;
    this._needsFit = false;
    return true;
  }

  _resize() {
    const parent = this._canvas.parentElement;
    if (!parent) return;
    const w = Math.max(1, parent.clientWidth);
    const h = Math.max(1, parent.clientHeight);
    this._dpr = window.devicePixelRatio || 1;
    this._canvas.style.width = w + 'px';
    this._canvas.style.height = h + 'px';
    this._canvas.width = Math.max(1, Math.round(w * this._dpr));
    this._canvas.height = Math.max(1, Math.round(h * this._dpr));
    if (this._needsFit) this._fitToView();
    this._render();
  }

  _mouse(e) {
    const b = this._canvas.getBoundingClientRect();
    return { x: e.clientX - b.left, y: e.clientY - b.top };
  }

  _toImg(sx, sy) {
    return { x: (sx - this._panX) / this._zoom, y: (sy - this._panY) / this._zoom };
  }

  _toScr(ix, iy) {
    return { x: ix * this._zoom + this._panX, y: iy * this._zoom + this._panY };
  }

  _selected() {
    return this._rects.find((r) => r.id === this._selectedId) || null;
  }

  _handlePoints(r) {
    const p = this._toScr(r.x, r.y);
    const w = r.w * this._zoom;
    const h = r.h * this._zoom;
    return {
      nw: { x: p.x, y: p.y },
      n: { x: p.x + w / 2, y: p.y },
      ne: { x: p.x + w, y: p.y },
      e: { x: p.x + w, y: p.y + h / 2 },
      se: { x: p.x + w, y: p.y + h },
      s: { x: p.x + w / 2, y: p.y + h },
      sw: { x: p.x, y: p.y + h },
      w: { x: p.x, y: p.y + h / 2 },
    };
  }

  _hitHandle(pt) {
    const r = this._selected();
    if (!r) return null;
    const points = this._handlePoints(r);
    for (const name of HANDLES) {
      const hp = points[name];
      if (Math.abs(pt.x - hp.x) <= HANDLE_HIT && Math.abs(pt.y - hp.y) <= HANDLE_HIT) return name;
    }
    return null;
  }

  _hitRect(ip) {
    let best = null;
    for (const r of this._rects) {
      if (ip.x >= r.x && ip.x <= r.x + r.w && ip.y >= r.y && ip.y <= r.y + r.h) {
        if (!best || r.w * r.h <= best.w * best.h) best = r;
      }
    }
    return best;
  }

  _nextName() {
    const used = new Set(this._rects.map((r) => r.name));
    let i = 0;
    while (used.has('sprite_' + i)) i++;
    return 'sprite_' + i;
  }

  _updateRect(id, patch) {
    let changed = false;
    this._rects = this._rects.map((r) => {
      if (r.id !== id) return r;
      if (r.x === patch.x && r.y === patch.y && r.w === patch.w && r.h === patch.h) return r;
      changed = true;
      return { ...r, ...patch };
    });
    if (changed) {
      this._render();
      this._emitChange();
    }
  }

  _onPointerDown(e) {
    this._canvas.focus({ preventScroll: true });
    const pt = this._mouse(e);
    if (e.button === 1 || (e.button === 0 && this._spaceDown)) {
      this._drag = { type: 'pan', startX: pt.x, startY: pt.y, panX: this._panX, panY: this._panY };
      this._canvas.setPointerCapture(e.pointerId);
      this._canvas.style.cursor = 'grabbing';
      e.preventDefault();
      return;
    }
    if (e.button !== 0 || !this._img) return;
    this._canvas.setPointerCapture(e.pointerId);
    const ip = this._toImg(pt.x, pt.y);
    const handle = this._hitHandle(pt);
    if (handle) {
      this._drag = { type: 'resize', id: this._selectedId, handle, startRect: { ...this._selected() }, startImg: ip };
      return;
    }
    const hit = this._hitRect(ip);
    if (hit) {
      this.selectRect(hit.id);
      this._drag = { type: 'move', id: hit.id, startRect: { ...hit }, startImg: ip };
    } else {
      this.selectRect(null);
      this._drag = { type: 'create', startImg: ip };
      this._draft = null;
    }
  }

  _onPointerMove(e) {
    const pt = this._mouse(e);
    if (!this._drag) {
      this._updateCursorIdle(pt);
      return;
    }
    const d = this._drag;
    if (d.type === 'pan') {
      this._panX = d.panX + (pt.x - d.startX);
      this._panY = d.panY + (pt.y - d.startY);
      this._render();
      return;
    }
    const ip = this._toImg(pt.x, pt.y);
    const iw = this._img.naturalWidth;
    const ih = this._img.naturalHeight;
    if (d.type === 'move') {
      const dx = Math.round(ip.x - d.startImg.x);
      const dy = Math.round(ip.y - d.startImg.y);
      this._updateRect(d.id, {
        x: clamp(d.startRect.x + dx, 0, Math.max(0, iw - d.startRect.w)),
        y: clamp(d.startRect.y + dy, 0, Math.max(0, ih - d.startRect.h)),
        w: d.startRect.w,
        h: d.startRect.h,
      });
    } else if (d.type === 'resize') {
      const dx = Math.round(ip.x - d.startImg.x);
      const dy = Math.round(ip.y - d.startImg.y);
      const r = d.startRect;
      let x1 = r.x;
      let x2 = r.x + r.w;
      let y1 = r.y;
      let y2 = r.y + r.h;
      if (d.handle.includes('w')) x1 = clamp(r.x + dx, 0, iw);
      if (d.handle.includes('e')) x2 = clamp(r.x + r.w + dx, 0, iw);
      if (d.handle === 'nw' || d.handle === 'n' || d.handle === 'ne') y1 = clamp(r.y + dy, 0, ih);
      if (d.handle === 'sw' || d.handle === 's' || d.handle === 'se') y2 = clamp(r.y + r.h + dy, 0, ih);
      const nx = Math.min(x1, x2);
      const ny = Math.min(y1, y2);
      const nw = Math.max(1, Math.abs(x2 - x1));
      const nh = Math.max(1, Math.abs(y2 - y1));
      this._updateRect(d.id, {
        x: clamp(nx, 0, Math.max(0, iw - nw)),
        y: clamp(ny, 0, Math.max(0, ih - nh)),
        w: nw,
        h: nh,
      });
    } else if (d.type === 'create') {
      const ax = clamp(Math.round(d.startImg.x), 0, iw);
      const ay = clamp(Math.round(d.startImg.y), 0, ih);
      const bx = clamp(Math.round(ip.x), 0, iw);
      const by = clamp(Math.round(ip.y), 0, ih);
      this._draft = {
        x: Math.min(ax, bx),
        y: Math.min(ay, by),
        w: Math.abs(bx - ax),
        h: Math.abs(by - ay),
      };
      this._render();
    }
  }

  _onPointerUp(e) {
    if (!this._drag) return;
    const d = this._drag;
    this._drag = null;
    if (this._canvas.hasPointerCapture(e.pointerId)) this._canvas.releasePointerCapture(e.pointerId);
    if (d.type === 'pan') {
      this._updateCursorIdle(this._mouse(e));
      return;
    }
    if (d.type === 'create') {
      const draft = this._draft;
      this._draft = null;
      if (draft && draft.w >= MIN_CREATE && draft.h >= MIN_CREATE) {
        const rect = {
          id: 'rect_' + Date.now().toString(36) + '_' + this._idSeq++,
          name: this._nextName(),
          ...draft,
        };
        this._rects = [...this._rects, rect];
        this._render();
        this._emitChange();
        this.selectRect(rect.id);
      } else {
        this._render();
      }
    }
  }

  _onWheel(e) {
    if (!this._img) return;
    e.preventDefault();
    const pt = this._mouse(e);
    const factor = e.deltaY < 0 ? 1.15 : 1 / 1.15;
    const next = clamp(this._zoom * factor, ZOOM_MIN, ZOOM_MAX);
    if (next === this._zoom) return;
    const ratio = next / this._zoom;
    this._panX = pt.x - (pt.x - this._panX) * ratio;
    this._panY = pt.y - (pt.y - this._panY) * ratio;
    this._zoom = next;
    this._render();
  }

  _onKeyDown(e) {
    if (e.code === 'Space') {
      if (!this._spaceDown) {
        this._spaceDown = true;
        if (!this._drag) this._canvas.style.cursor = 'grab';
      }
      e.preventDefault();
      return;
    }
    if ((e.key === 'Delete' || e.key === 'Backspace') && this._selectedId) {
      e.preventDefault();
      const id = this._selectedId;
      this._rects = this._rects.filter((r) => r.id !== id);
      this._selectedId = null;
      this._render();
      this._emitChange();
      this._emit('select', null);
    }
  }

  _onKeyUp(e) {
    if (e.code === 'Space') {
      this._spaceDown = false;
      if (!this._drag) this._updateCursorIdle(null);
    }
  }

  _updateCursorIdle(pt) {
    if (this._spaceDown) {
      this._canvas.style.cursor = 'grab';
      return;
    }
    if (!this._img || !pt) {
      this._canvas.style.cursor = 'default';
      return;
    }
    const handle = this._hitHandle(pt);
    if (handle) {
      this._canvas.style.cursor = CURSORS[handle];
      return;
    }
    const hit = this._hitRect(this._toImg(pt.x, pt.y));
    this._canvas.style.cursor = hit ? 'move' : 'crosshair';
  }

  _render() {
    const ctx = this._ctx;
    const cw = this._canvas.clientWidth;
    const ch = this._canvas.clientHeight;
    ctx.setTransform(this._dpr, 0, 0, this._dpr, 0, 0);
    ctx.fillStyle = '#1b1b1f';
    ctx.fillRect(0, 0, cw, ch);
    if (!this._img) return;

    const origin = this._toScr(0, 0);
    const iw = this._img.naturalWidth * this._zoom;
    const ih = this._img.naturalHeight * this._zoom;

    ctx.fillStyle = this._pattern;
    ctx.fillRect(origin.x, origin.y, iw, ih);

    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(this._img, origin.x, origin.y, iw, ih);

    for (const r of this._rects) {
      if (r.id !== this._selectedId) this._drawRect(ctx, r, false);
    }
    const sel = this._selected();
    if (sel) this._drawRect(ctx, sel, true);

    if (this._draft && this._draft.w > 0 && this._draft.h > 0) {
      const p = this._toScr(this._draft.x, this._draft.y);
      ctx.save();
      ctx.strokeStyle = '#7ee787';
      ctx.setLineDash([4, 3]);
      ctx.lineWidth = 1;
      ctx.strokeRect(p.x + 0.5, p.y + 0.5, this._draft.w * this._zoom, this._draft.h * this._zoom);
      ctx.restore();
    }
  }

  _drawRect(ctx, r, selected) {
    const p = this._toScr(r.x, r.y);
    const w = r.w * this._zoom;
    const h = r.h * this._zoom;

    if (selected) {
      ctx.fillStyle = 'rgba(255, 176, 32, 0.10)';
      ctx.fillRect(p.x, p.y, w, h);
    }
    ctx.strokeStyle = selected ? '#ffb020' : '#4f8df0';
    ctx.lineWidth = selected ? 2 : 1;
    ctx.strokeRect(p.x + 0.5, p.y + 0.5, w, h);

    ctx.font = '11px system-ui, sans-serif';
    const tw = ctx.measureText(r.name).width;
    const labelY = p.y >= 16 ? p.y - 15 : p.y + 1;
    ctx.fillStyle = selected ? 'rgba(255, 176, 32, 0.9)' : 'rgba(40, 60, 100, 0.85)';
    ctx.fillRect(p.x, labelY, tw + 8, 14);
    ctx.fillStyle = selected ? '#1b1b1f' : '#dce3f0';
    ctx.textBaseline = 'middle';
    ctx.fillText(r.name, p.x + 4, labelY + 7);

    if (selected) {
      const points = this._handlePoints(r);
      const s = HANDLE_DRAW;
      for (const name of HANDLES) {
        const hp = points[name];
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(hp.x - s / 2, hp.y - s / 2, s, s);
        ctx.strokeStyle = '#1b1b1f';
        ctx.lineWidth = 1;
        ctx.strokeRect(hp.x - s / 2 + 0.5, hp.y - s / 2 + 0.5, s - 1, s - 1);
      }
    }
  }
}
