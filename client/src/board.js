import { cardSvg, label } from "./card.js";
import { playSfx } from "./sfx.js";

export const CARD_KEYS = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "0", "-", "="];

export class Board {
  constructor(el, onPick) {
    this.el = el;
    this.onPick = onPick;
    this.cards = [];
    this.version = -1;
    this.selected = new Set();
    this.locked = false;
  }

  setState(state) {
    this.version = state.version;
    this.cards = state.board;
    const ids = new Set(this.cards.map((card) => card.id));
    for (const id of [...this.selected]) if (!ids.has(id)) this.selected.delete(id);
    this.locked = false;
    this.render();
  }

  setLocked(v) { this.locked = v; this.refresh(); }

  // Toggling classes only: a full re-render would detach nodes mid-click and churn the DOM.
  refresh() {
    for (const btn of this.el.querySelectorAll(".card")) {
      const on = this.selected.has(Number(btn.dataset.id));
      btn.classList.toggle("selected", on);
      btn.classList.toggle("pending", on && this.locked);
      btn.setAttribute("aria-pressed", on ? "true" : "false");
    }
  }

  flash(kind, ids) {
    for (const btn of this.el.querySelectorAll(".card")) {
      if (ids.includes(Number(btn.dataset.id))) btn.classList.add(kind);
    }
  }

  clearSelection() {
    this.selected.clear();
    for (const btn of this.el.querySelectorAll(".card")) btn.classList.remove("selected", "bad", "good", "hint");
    this.refresh();
  }

  clearHints() {
    for (const btn of this.el.querySelectorAll(".card.hint")) btn.classList.remove("hint");
  }

  toggle(id) {
    if (this.locked) return;
    if (this.selected.has(id)) this.selected.delete(id);
    else {
      if (this.selected.size >= 3) return;
      this.selected.add(id);
    }
    playSfx("pick");
    this.refresh();
    if (this.selected.size === 3) {
      this.locked = true;
      this.refresh();
      this.onPick(this.version, [...this.selected]);
    }
  }

  render() {
    const activeCard = document.activeElement;
    const activeId = this.el.contains(activeCard) && activeCard.classList.contains("card")
      ? Number(activeCard.dataset.id)
      : null;
    this.el.innerHTML = "";
    this.cards.forEach((card, i) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "card";
      if (this.selected.has(card.id)) btn.classList.add("selected");
      if (this.locked && this.selected.has(card.id)) btn.classList.add("pending");
      btn.dataset.id = String(card.id);
      btn.setAttribute("aria-label", `Card ${i + 1}: ${label(card)}`);
      btn.setAttribute("aria-pressed", this.selected.has(card.id) ? "true" : "false");
      btn.setAttribute("aria-keyshortcuts", CARD_KEYS[i] || "");
      btn.title = `Keyboard shortcut: ${CARD_KEYS[i] || ""}`;
      btn.innerHTML = cardSvg(card);
      btn.addEventListener("click", () => this.toggle(card.id));
      this.el.appendChild(btn);
    });
    if (activeId !== null && !Number.isNaN(activeId)) {
      const target = [...this.el.querySelectorAll(".card")].find((btn) => Number(btn.dataset.id) === activeId);
      if (target) target.focus();
      else this.el.querySelector(".card")?.focus(); // removed card: keep keyboard focus inside the board
    }
  }
}
