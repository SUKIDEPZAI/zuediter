export class ContextMenu {
  constructor(container = document.body) {
    this.container = container;
    this.el = document.createElement("div");
    this.el.className = "bk-context-menu";
    this.el.hidden = true;
    this.container.append(this.el);

    this._onDocClick = (e) => {
      if (!this.el.hidden && !this.el.contains(e.target)) {
        this.hide();
      }
    };
    this._onKeyDown = (e) => {
      if (e.key === "Escape") this.hide();
    };
    document.addEventListener("pointerdown", this._onDocClick);
    document.addEventListener("keydown", this._onKeyDown);
  }

  show(x, y, items) {
    this.el.replaceChildren();
    for (const item of items) {
      if (item.separator) {
        const sep = document.createElement("div");
        sep.className = "bk-context-sep";
        this.el.append(sep);
        continue;
      }
      const btn = document.createElement("button");
      btn.className = `bk-context-item${item.danger ? " danger" : ""}`;
      btn.disabled = Boolean(item.disabled);
      btn.textContent = item.label;
      btn.onclick = () => {
        this.hide();
        item.action?.();
      };
      this.el.append(btn);
    }

    this.el.hidden = false;
    const rect = this.el.getBoundingClientRect();
    const maxX = Math.max(8, window.innerWidth - rect.width - 8);
    const maxY = Math.max(8, window.innerHeight - rect.height - 8);
    this.el.style.left = `${Math.min(x, maxX)}px`;
    this.el.style.top = `${Math.min(y, maxY)}px`;
  }

  hide() {
    this.el.hidden = true;
  }

  destroy() {
    document.removeEventListener("pointerdown", this._onDocClick);
    document.removeEventListener("keydown", this._onKeyDown);
    this.el.remove();
  }
}
