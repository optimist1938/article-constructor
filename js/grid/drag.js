// Drag a claim card by its number. Drop inside a row: it sits beside those cards. Drop between rows: it gets its own line.

import { h } from "../ui/dom.js";
import { act } from "../state/store.js";

// Set while a drag ends, so the click that follows the drop does not count as a click on the number.
export const dragState = { justDragged: false };

// `rerender()` repaints the section when a drag ends without a drop.
export function startDrag(e, sec, c, rerender) {
  const card = e.currentTarget.closest(".claim"), box = document.getElementById("claims");
  const x0 = e.clientX, y0 = e.clientY;
  let ghost = null, bar = null, drop = null, offX = 0, offY = 0;
  const rowsNow = () => [...box.querySelectorAll(".row")];
  function where(px, py) {
    const rows = rowsNow(), br = box.getBoundingClientRect();
    const rects = rows.map(r => r.getBoundingClientRect());
    for (let i = 0; i < rows.length; i++) {
      const r = rects[i], band = Math.min(18, r.height * 0.22);
      const above = i === 0 ? -Infinity : (rects[i - 1].bottom + r.top) / 2;
      if (py < r.top + band && py >= above) return { newRow: i, y: (i === 0 ? r.top - 17 : (rects[i - 1].bottom + r.top) / 2) - br.top };
      if (py <= r.bottom - band) {
        const cards = [...rows[i].querySelectorAll(".claim")].filter(el => el !== card);
        let k = 0; for (const el of cards) { const q = el.getBoundingClientRect(); if (px > q.left + q.width / 2) k++; }
        const ref = cards[k] ? cards[k].getBoundingClientRect().left - 7 : (cards[k - 1] ? cards[k - 1].getBoundingClientRect().right + 7 : r.left);
        return { row: i, k, x: ref - br.left, top: r.top - br.top, h: r.height };
      }
      const next = rects[i + 1];
      if (!next || py < (r.bottom + next.top) / 2) return { newRow: i + 1, y: (next ? (r.bottom + next.top) / 2 : r.bottom + 17) - br.top };
    }
    return { newRow: rows.length, y: br.height };
  }
  function move(ev) {
    if (!ghost) {
      if (Math.hypot(ev.clientX - x0, ev.clientY - y0) < 6) return;
      const r = card.getBoundingClientRect(); offX = x0 - r.left; offY = y0 - r.top;
      ghost = card.cloneNode(true); ghost.querySelectorAll("[id]").forEach(n => n.removeAttribute("id"));
      ghost.classList.add("ghost"); ghost.style.width = r.width + "px"; document.body.append(ghost);
      card.classList.add("dragging"); document.body.style.userSelect = "none"; getSelection()?.removeAllRanges(); bar = h("div", { class: "dropbar" }); box.append(bar);
      box.querySelector(".arrows")?.remove();
    }
    ev.preventDefault();
    ghost.style.left = ev.clientX - offX + "px"; ghost.style.top = ev.clientY - offY + "px";
    if (ev.clientY < 70) window.scrollBy(0, -14); else if (ev.clientY > innerHeight - 70) window.scrollBy(0, 14);
    drop = where(ev.clientX, ev.clientY);
    Object.assign(bar.style, "newRow" in drop
      ? { left: "0px", width: "100%", top: drop.y - 2 + "px", height: "4px" }
      : { left: drop.x - 2 + "px", width: "4px", top: drop.top + "px", height: drop.h + "px" });
  }
  function up() {
    removeEventListener("pointermove", move); removeEventListener("pointerup", up); removeEventListener("pointercancel", up);
    if (!ghost) return;
    dragState.justDragged = true; setTimeout(() => { dragState.justDragged = false; }, 0);
    ghost.remove(); bar.remove(); card.classList.remove("dragging"); document.body.style.userSelect = "";
    const ids = rowsNow().map(r => [...r.querySelectorAll(".claim")].map(el => el.dataset.cid).filter(id => id !== c.id));
    if (!drop) return rerender();
    if ("newRow" in drop) ids.splice(drop.newRow, 0, [c.id]); else ids[drop.row].splice(drop.k, 0, c.id);
    const rows = ids.filter(r => r.length), byId = Object.fromEntries(sec.claims.map(x => [x.id, x]));
    act(() => { sec.claims = rows.flat().map(id => byId[id]); rows.forEach((r, ri) => r.forEach(id => { byId[id].row = ri; })); });
  }
  addEventListener("pointermove", move, { passive: false }); addEventListener("pointerup", up); addEventListener("pointercancel", up);
}
