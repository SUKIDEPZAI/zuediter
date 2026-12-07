export const MIN_ZOOM = 20;
export const MAX_ZOOM = 220;

export function clampZoom(value) {
  return Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, Number(value) || 70));
}

export function computeZoomAtPoint({ currentZoom, nextZoom, anchorOffsetX, scrollLeft }) {
  const oldZ = clampZoom(currentZoom);
  const newZ = clampZoom(nextZoom);
  const focalTime = (Math.max(0, scrollLeft) + Math.max(0, anchorOffsetX)) / oldZ;
  const nextScrollLeft = Math.max(0, focalTime * newZ - Math.max(0, anchorOffsetX));
  return { zoom: newZ, scrollLeft: nextScrollLeft };
}

export function computeFitZoom(durationSec, viewportWidthPx) {
  const dur = Math.max(5, Number(durationSec) || 5);
  const width = Math.max(200, (Number(viewportWidthPx) || 800) - 40);
  return clampZoom(width / dur);
}

export class ZoomController {
  constructor({ scrollEl, initialZoom = 70, onZoomChange = () => {} }) {
    this.scrollEl = scrollEl;
    this.zoom = clampZoom(initialZoom);
    this.onZoomChange = onZoomChange;
    this.pinchStartDist = null;
    this.pinchStartZoom = this.zoom;

    if (this.scrollEl) {
      this.bindWheelAndTouch();
    }
  }

  setZoom(nextZoom, anchorClientX = null) {
    const newZ = clampZoom(nextZoom);
    if (Math.abs(newZ - this.zoom) < 0.01) return this.zoom;

    if (this.scrollEl && anchorClientX !== null) {
      const rect = this.scrollEl.getBoundingClientRect();
      const anchorOffsetX = Math.max(0, anchorClientX - rect.left - 190);
      const { zoom, scrollLeft } = computeZoomAtPoint({
        currentZoom: this.zoom,
        nextZoom: newZ,
        anchorOffsetX,
        scrollLeft: this.scrollEl.scrollLeft,
      });
      this.zoom = zoom;
      this.onZoomChange(this.zoom);
      this.scrollEl.scrollLeft = scrollLeft;
    } else {
      this.zoom = newZ;
      this.onZoomChange(this.zoom);
    }
    return this.zoom;
  }

  zoomToPlayhead(nextZoom, playheadSec) {
    const newZ = clampZoom(nextZoom);
    if (Math.abs(newZ - this.zoom) < 0.01) return this.zoom;
    const oldZ = this.zoom;
    this.zoom = newZ;
    this.onZoomChange(this.zoom);
    if (this.scrollEl) {
      const playheadOldX = playheadSec * oldZ;
      const offsetInView = playheadOldX - this.scrollEl.scrollLeft;
      this.scrollEl.scrollLeft = Math.max(0, playheadSec * newZ - offsetInView);
    }
    return this.zoom;
  }

  fitToTimeline(durationSec) {
    const width = this.scrollEl ? Math.max(300, this.scrollEl.clientWidth - 190) : 800;
    const fit = computeFitZoom(durationSec, width);
    this.zoom = fit;
    this.onZoomChange(this.zoom);
    if (this.scrollEl) this.scrollEl.scrollLeft = 0;
    return this.zoom;
  }

  bindWheelAndTouch() {
    this.scrollEl.addEventListener(
      "wheel",
      (event) => {
        if (event.ctrlKey || event.metaKey) {
          event.preventDefault();
          const factor = event.deltaY < 0 ? 1.12 : 0.89;
          this.setZoom(this.zoom * factor, event.clientX);
        } else if (event.shiftKey) {
          event.preventDefault();
          this.scrollEl.scrollLeft += event.deltaY;
        }
      },
      { passive: false }
    );

    this.scrollEl.addEventListener(
      "touchstart",
      (event) => {
        if (event.touches.length === 2) {
          const dx = event.touches[0].clientX - event.touches[1].clientX;
          const dy = event.touches[0].clientY - event.touches[1].clientY;
          this.pinchStartDist = Math.hypot(dx, dy);
          this.pinchStartZoom = this.zoom;
        }
      },
      { passive: true }
    );

    this.scrollEl.addEventListener(
      "touchmove",
      (event) => {
        if (event.touches.length === 2 && this.pinchStartDist) {
          event.preventDefault();
          const dx = event.touches[0].clientX - event.touches[1].clientX;
          const dy = event.touches[0].clientY - event.touches[1].clientY;
          const dist = Math.hypot(dx, dy);
          const centerX = (event.touches[0].clientX + event.touches[1].clientX) / 2;
          this.setZoom(this.pinchStartZoom * (dist / this.pinchStartDist), centerX);
        }
      },
      { passive: false }
    );

    this.scrollEl.addEventListener(
      "touchend",
      (event) => {
        if (event.touches.length < 2) this.pinchStartDist = null;
      },
      { passive: true }
    );
  }
}
