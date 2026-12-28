export interface NormalizedViewportState {
  zoom: number;
  rx: number;
  ry: number;
}

export interface ImageViewportOptions {
  minZoom?: number;
  maxZoom?: number;
  onChange?: (state: NormalizedViewportState, percent: number) => void;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function normalizeWheelDelta(delta: number, mode: number): number {
  if (mode === 1) return delta * 16;
  if (mode === 2) return delta * 120;
  return delta;
}

export class ImageViewport {
  public readonly container: HTMLElement;
  private readonly minZoom: number;
  private readonly maxZoom: number;
  private readonly onChange?: (state: NormalizedViewportState, percent: number) => void;

  private imgEl: HTMLImageElement;
  private placeholderEl: HTMLSpanElement;
  private badgeEl: HTMLSpanElement;

  private natW = 0;
  private natH = 0;
  private fitScale = 1;
  private zoom = 1;
  private tx = 0;
  private ty = 0;
  private loaded = false;
  private currentSrc = '';

  private activePointers = new Map<number, { x: number; y: number }>();
  private lastPan: { x: number; y: number } | null = null;
  private lastPinchDist = 0;
  private resizeObserver: ResizeObserver | null = null;

  constructor(container: HTMLElement, opts: ImageViewportOptions = {}) {
    this.container = container;
    this.minZoom = opts.minZoom ?? 0.5;
    this.maxZoom = opts.maxZoom ?? 12;
    this.onChange = opts.onChange;

    this.container.classList.add('ef-vp-stage');
    this.container.innerHTML = '';

    this.imgEl = document.createElement('img');
    this.imgEl.className = 'ef-vp-img hidden';
    this.imgEl.draggable = false;

    this.placeholderEl = document.createElement('span');
    this.placeholderEl.className = 'run-thumb-label';
    this.placeholderEl.textContent = '载入中…';

    this.badgeEl = document.createElement('span');
    this.badgeEl.className = 'ef-vp-badge hidden';
    this.badgeEl.textContent = '100%';

    this.container.append(this.imgEl, this.placeholderEl, this.badgeEl);

    this.imgEl.addEventListener('load', () => {
      this.natW = this.imgEl.naturalWidth || 1;
      this.natH = this.imgEl.naturalHeight || 1;
      this.loaded = true;
      this.placeholderEl.classList.add('hidden');
      this.imgEl.classList.remove('hidden');
      this.badgeEl.classList.remove('hidden');
      if (this.pendingPreserve) {
        this.pendingPreserve = false;
        this.recomputeLayout();
      } else {
        this.computeFitScale();
        this.zoom = 1;
        this.centerImage();
        this.render(true);
      }
    });

    this.imgEl.addEventListener('error', () => {
      if (!this.currentSrc) return;
      this.setPlaceholder('无法加载图片');
    });

    this.bindEvents();

    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(() => {
        if (this.loaded) this.recomputeLayout();
      });
      this.resizeObserver.observe(this.container);
    }
  }

  private pendingPreserve = false;

  public hasImage(): boolean {
    return this.loaded && this.natW > 0 && this.natH > 0;
  }

  public getZoomPercent(): number {
    return Math.round(this.zoom * 100);
  }

  public setPlaceholder(text: string): void {
    this.currentSrc = '';
    this.loaded = false;
    this.natW = 0;
    this.natH = 0;
    this.pendingPreserve = false;
    this.imgEl.removeAttribute('src');
    this.imgEl.classList.add('hidden');
    this.badgeEl.classList.add('hidden');
    this.placeholderEl.textContent = text;
    this.placeholderEl.classList.remove('hidden');
  }

  public setImage(src: string, alt = '', preserveTransform = false): void {
    if (!src) {
      this.setPlaceholder('无成图');
      return;
    }
    this.imgEl.alt = alt;
    if (this.currentSrc === src && this.loaded) {
      if (!preserveTransform) this.resetFit(true);
      else this.recomputeLayout();
      return;
    }
    this.pendingPreserve = preserveTransform && this.loaded;
    this.currentSrc = src;
    if (!preserveTransform) {
      this.loaded = false;
      this.imgEl.classList.add('hidden');
      this.badgeEl.classList.add('hidden');
      this.placeholderEl.textContent = '载入中…';
      this.placeholderEl.classList.remove('hidden');
    }
    this.imgEl.src = src;
    if (this.imgEl.complete && this.imgEl.naturalWidth > 0) {
      this.natW = this.imgEl.naturalWidth;
      this.natH = this.imgEl.naturalHeight;
      this.loaded = true;
      this.placeholderEl.classList.add('hidden');
      this.imgEl.classList.remove('hidden');
      this.badgeEl.classList.remove('hidden');
      if (this.pendingPreserve) {
        this.pendingPreserve = false;
        this.recomputeLayout();
      } else {
        this.computeFitScale();
        this.zoom = 1;
        this.centerImage();
        this.render(true);
      }
    }
  }

  public recomputeLayout(): void {
    if (!this.hasImage()) return;
    const prevNorm = this.getNormalizedState();
    this.computeFitScale();
    this.applyNormalizedState(prevNorm);
  }

  public resetFit(emit = true): void {
    if (!this.hasImage()) return;
    this.computeFitScale();
    this.zoom = 1;
    this.centerImage();
    this.render(emit);
  }

  public setActualSize(emit = true): void {
    if (!this.hasImage()) return;
    this.computeFitScale();
    const boxW = this.container.clientWidth || 1;
    const boxH = this.container.clientHeight || 1;
    const targetZoom = clamp(1 / Math.max(this.fitScale, 0.001), this.minZoom, this.maxZoom);
    this.zoomTo(targetZoom, boxW / 2, boxH / 2, emit);
  }

  public zoomBy(factor: number, anchorX?: number, anchorY?: number, emit = true): void {
    if (!this.hasImage()) return;
    const boxW = this.container.clientWidth || 1;
    const boxH = this.container.clientHeight || 1;
    const ax = anchorX ?? boxW / 2;
    const ay = anchorY ?? boxH / 2;
    this.zoomTo(this.zoom * factor, ax, ay, emit);
  }

  public zoomTo(nextZoomRaw: number, anchorX: number, anchorY: number, emit = true): void {
    if (!this.hasImage()) return;
    this.computeFitScale();
    const prevZoom = this.zoom;
    const nextZoom = clamp(nextZoomRaw, this.minZoom, this.maxZoom);
    const prevScale = this.fitScale * prevZoom;
    const nextScale = this.fitScale * nextZoom;
    if (prevScale <= 0 || nextScale <= 0) return;

    const imgX = (anchorX - this.tx) / prevScale;
    const imgY = (anchorY - this.ty) / prevScale;
    this.zoom = nextZoom;
    this.tx = anchorX - imgX * nextScale;
    this.ty = anchorY - imgY * nextScale;
    this.clampPan();
    this.render(emit);
  }

  public getNormalizedState(): NormalizedViewportState {
    if (!this.hasImage()) return { zoom: 1, rx: 0.5, ry: 0.5 };
    const boxW = this.container.clientWidth || 1;
    const boxH = this.container.clientHeight || 1;
    const scale = this.fitScale * this.zoom;
    const curW = Math.max(1, this.natW * scale);
    const curH = Math.max(1, this.natH * scale);
    return {
      zoom: this.zoom,
      rx: (boxW / 2 - this.tx) / curW,
      ry: (boxH / 2 - this.ty) / curH,
    };
  }

  public applyNormalizedState(norm: NormalizedViewportState): void {
    if (!this.hasImage()) return;
    this.computeFitScale();
    const boxW = this.container.clientWidth || 1;
    const boxH = this.container.clientHeight || 1;
    this.zoom = clamp(norm.zoom, this.minZoom, this.maxZoom);
    const scale = this.fitScale * this.zoom;
    const curW = this.natW * scale;
    const curH = this.natH * scale;
    this.tx = boxW / 2 - norm.rx * curW;
    this.ty = boxH / 2 - norm.ry * curH;
    this.clampPan();
    this.render(false);
  }

  private computeFitScale(): void {
    const boxW = this.container.clientWidth;
    const boxH = this.container.clientHeight;
    if (boxW <= 0 || boxH <= 0 || this.natW <= 0 || this.natH <= 0) {
      this.fitScale = 1;
      return;
    }
    this.fitScale = Math.min(boxW / this.natW, boxH / this.natH);
  }

  private centerImage(): void {
    const boxW = this.container.clientWidth || 0;
    const boxH = this.container.clientHeight || 0;
    const scale = this.fitScale * this.zoom;
    this.tx = (boxW - this.natW * scale) / 2;
    this.ty = (boxH - this.natH * scale) / 2;
    this.clampPan();
  }

  private clampPan(): void {
    const boxW = this.container.clientWidth || 0;
    const boxH = this.container.clientHeight || 0;
    const scale = this.fitScale * this.zoom;
    const curW = this.natW * scale;
    const curH = this.natH * scale;

    if (curW <= boxW) {
      this.tx = (boxW - curW) / 2;
    } else {
      this.tx = clamp(this.tx, boxW - curW, 0);
    }

    if (curH <= boxH) {
      this.ty = (boxH - curH) / 2;
    } else {
      this.ty = clamp(this.ty, boxH - curH, 0);
    }
  }

  private render(emit: boolean): void {
    if (!this.hasImage()) return;
    const scale = this.fitScale * this.zoom;
    this.imgEl.style.width = `${this.natW}px`;
    this.imgEl.style.height = `${this.natH}px`;
    this.imgEl.style.transform = `translate3d(${this.tx.toFixed(2)}px, ${this.ty.toFixed(2)}px, 0) scale(${scale.toFixed(5)})`;
    const pct = this.getZoomPercent();
    this.badgeEl.textContent = `${pct}%`;
    if (emit && this.onChange) {
      this.onChange(this.getNormalizedState(), pct);
    }
  }

  private bindEvents(): void {
    this.container.addEventListener(
      'wheel',
      (e) => {
        if (!this.hasImage()) return;
        e.preventDefault();
        e.stopPropagation();

        const dx = normalizeWheelDelta(e.deltaX, e.deltaMode);
        const dy = normalizeWheelDelta(e.deltaY, e.deltaMode);

        if (e.ctrlKey || e.metaKey) {
          const rect = this.container.getBoundingClientRect();
          const factor = Math.exp(-dy * 0.0022);
          this.zoomTo(this.zoom * factor, e.clientX - rect.left, e.clientY - rect.top, true);
          return;
        }

        if (e.shiftKey) {
          const horiz = Math.abs(dx) > Math.abs(dy) ? dx : dy;
          this.tx -= horiz;
          this.clampPan();
          this.render(true);
          return;
        }

        this.tx -= dx;
        this.ty -= dy;
        this.clampPan();
        this.render(true);
      },
      { passive: false },
    );

    this.container.addEventListener('pointerdown', (e) => {
      if (!this.hasImage()) return;
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      this.container.setPointerCapture(e.pointerId);
      this.activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

      if (this.activePointers.size === 1) {
        this.lastPan = { x: e.clientX, y: e.clientY };
        this.lastPinchDist = 0;
        this.container.classList.add('is-panning');
      } else if (this.activePointers.size === 2) {
        this.lastPan = null;
        const pts = Array.from(this.activePointers.values());
        this.lastPinchDist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      }
    });

    this.container.addEventListener('pointermove', (e) => {
      if (!this.activePointers.has(e.pointerId)) return;
      this.activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

      if (this.activePointers.size === 1 && this.lastPan) {
        const dx = e.clientX - this.lastPan.x;
        const dy = e.clientY - this.lastPan.y;
        this.lastPan = { x: e.clientX, y: e.clientY };
        this.tx += dx;
        this.ty += dy;
        this.clampPan();
        this.render(true);
      } else if (this.activePointers.size === 2) {
        const pts = Array.from(this.activePointers.values());
        const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
        if (this.lastPinchDist > 8 && dist > 8) {
          const rect = this.container.getBoundingClientRect();
          const cx = (pts[0].x + pts[1].x) / 2 - rect.left;
          const cy = (pts[0].y + pts[1].y) / 2 - rect.top;
          this.zoomTo(this.zoom * (dist / this.lastPinchDist), cx, cy, true);
        }
        this.lastPinchDist = dist;
      }
    });

    const endPointer = (e: PointerEvent) => {
      this.activePointers.delete(e.pointerId);
      try {
        if (this.container.hasPointerCapture(e.pointerId)) {
          this.container.releasePointerCapture(e.pointerId);
        }
      } catch {
        // Ignore
      }
      if (this.activePointers.size === 1) {
        const rem = Array.from(this.activePointers.values())[0];
        this.lastPan = { x: rem.x, y: rem.y };
        this.lastPinchDist = 0;
      } else if (this.activePointers.size === 0) {
        this.lastPan = null;
        this.lastPinchDist = 0;
        this.container.classList.remove('is-panning');
      }
    };

    this.container.addEventListener('pointerup', endPointer);
    this.container.addEventListener('pointercancel', endPointer);

    this.container.addEventListener('dblclick', (e) => {
      if (!this.hasImage()) return;
      e.preventDefault();
      if (Math.abs(this.zoom - 1) > 0.08) {
        this.resetFit(true);
      } else {
        const rect = this.container.getBoundingClientRect();
        this.zoomTo(2.5, e.clientX - rect.left, e.clientY - rect.top, true);
      }
    });
  }
}
