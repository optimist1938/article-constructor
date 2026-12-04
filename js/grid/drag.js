// Dragging on the claim grid. A card is dragged by its number (a photo or drawing card also by its picture), a photo
// inside a claim by the photo itself, and files from the computer are dropped the same way (see media.js).
// Where it lands:
//   inside a row       it sits beside those cards (a bar shows where)
//   between rows       it gets its own line
//   onto a claim card  a photo goes inside that claim (the card is outlined); only photos can do this

import { h } from "../ui/dom.js";
import { store, act } from "../state/store.js";
import { allClaims } from "../state/model.js";

// Set while a drag ends, so the click that follows the drop does not count as a click on what was dragged.
export const dragState = { justDragged: false };

// A claim card a photo can go into: an ordinary claim, not a figure or a subsection block.
const holdsPhotos = el => el.matches(".claim:not(.figcard):not(.subblock)");

// The spot under the pointer: { row, k } (beside the cards of row `row`, before the k-th), { newRow } (a line of its
// own before row `newRow`), or { into: cid } (into a claim). `skip` is the card being moved, left out of the rows;
// `into` allows dropping into claims other than `noInto`.
export function dropSpot(box, px, py, { skip = null, into = false, noInto = null } = {}) {
  const rows = [...box.querySelectorAll(":scope > .row")], br = box.getBoundingClientRect();
  if (into) for (const el of box.querySelectorAll(".claim")) {
    if (el === skip || el === noInto || !holdsPhotos(el)) continue;
    const q = el.getBoundingClientRect();
    // Near a card's left or right edge still means "beside it".
    if (px > q.left + 28 && px < q.right - 28 && py > q.top && py < q.bottom) return { into: el.dataset.cid, el };
  }
  const rects = rows.map(r => r.getBoundingClientRect());
  for (let i = 0; i < rows.length; i++) {
    const r = rects[i], band = Math.min(18, r.height * 0.22);
    const above = i === 0 ? -Infinity : (rects[i - 1].bottom + r.top) / 2;
    if (py < r.top + band && py >= above) return { newRow: i, y: (i === 0 ? r.top - 17 : (rects[i - 1].bottom + r.top) / 2) - br.top };
    if (py <= r.bottom - band) {
      const cards = [...rows[i].querySelectorAll(".claim")].filter(el => el !== skip);
      let k = 0; for (const el of cards) { const q = el.getBoundingClientRect(); if (px > q.left + q.width / 2) k++; }
      const ref = cards[k] ? cards[k].getBoundingClientRect().left - 7 : (cards[k - 1] ? cards[k - 1].getBoundingClientRect().right + 7 : r.left);
      return { row: i, k, x: ref - br.left, top: r.top - br.top, h: r.height };
    }
    const next = rects[i + 1];
    if (!next || py < (r.bottom + next.top) / 2) return { newRow: i + 1, y: (next ? (r.bottom + next.top) / 2 : r.bottom + 17) - br.top };
  }
  return { newRow: rows.length, y: rows.length ? br.height : 20 };
}

// Show a spot: a bar in the grid, or an outline on the claim it goes into. Returns a function that hides it.
export function showSpot(box, spot) {
  box.querySelectorAll(".dropin").forEach(el => el.classList.remove("dropin"));
  let bar = box.querySelector(":scope > .dropbar");
  if (!spot || spot.into) { bar?.remove(); spot?.el.classList.add("dropin"); return; }
  if (!bar) { bar = h("div", { class: "dropbar" }); box.append(bar); }
  Object.assign(bar.style, "newRow" in spot
    ? { left: "0px", width: "100%", top: spot.y - 2 + "px", height: "4px" }
    : { left: spot.x - 2 + "px", width: "4px", top: spot.top + "px", height: spot.h + "px" });
}
export const hideSpot = box => showSpot(box, null);

// Put `card` (already in the section, or new) at a row spot. Call inside act(). The order is read off the grid on the page.
export function placeCard(sec, card, spot, box = document.getElementById("claims")) {
  const ids = [...box.querySelectorAll(":scope > .row")].map(r => [...r.querySelectorAll(".claim")].map(el => el.dataset.cid).filter(id => id && id !== card.id));
  if (!spot || spot.into) spot = { newRow: ids.length };
  if ("newRow" in spot) ids.splice(spot.newRow, 0, [card.id]); else ids[spot.row].splice(spot.k, 0, card.id);
  const rows = ids.filter(r => r.length), byId = Object.fromEntries([...sec.claims, card].map(x => [x.id, x]));
  // Cards of the section not drawn on the page (none, normally) keep their place after the others.
  const seen = new Set(rows.flat()), rest = sec.claims.filter(x => !seen.has(x.id));
  sec.claims = [...rows.flat().map(id => byId[id]).filter(Boolean), ...rest];
  rows.forEach((r, ri) => r.forEach(id => { if (byId[id]) byId[id].row = ri; }));
  rest.forEach((x, i) => { x.row = rows.length + i; });
}

// Follow the pointer from a pointerdown `e` on `from` (the element that becomes the ghost), showing where a drop
// would land; `onDrop(spot)` runs on release (spot may be null), `onCancel()` when the pointer never moved far.
export function dragAround(e, from, { skip = null, into = false, noInto = null, onDrop, onCancel = () => {} }) {
  const box = document.getElementById("claims"); if (!box) return;
  const x0 = e.clientX, y0 = e.clientY;
  let ghost = null, spot = null, offX = 0, offY = 0;
  function move(ev) {
    if (!ghost) {
      if (Math.hypot(ev.clientX - x0, ev.clientY - y0) < 6) return;
      const r = from.getBoundingClientRect(); offX = x0 - r.left; offY = y0 - r.top;
      ghost = from.cloneNode(true); ghost.querySelectorAll("[id]").forEach(n => n.removeAttribute("id")); ghost.removeAttribute("id");
      ghost.classList.add("ghost"); ghost.style.width = r.width + "px"; document.body.append(ghost);
      (skip || from).classList.add("dragging"); document.body.style.userSelect = "none"; getSelection()?.removeAllRanges();
      box.querySelector(".arrows")?.remove();
    }
    ev.preventDefault();
    ghost.style.left = ev.clientX - offX + "px"; ghost.style.top = ev.clientY - offY + "px";
    if (ev.clientY < 70) window.scrollBy(0, -14); else if (ev.clientY > innerHeight - 70) window.scrollBy(0, 14);
    spot = dropSpot(box, ev.clientX, ev.clientY, { skip, into, noInto });
    showSpot(box, spot);
  }
  function up() {
    removeEventListener("pointermove", move); removeEventListener("pointerup", up); removeEventListener("pointercancel", up);
    if (!ghost) return onCancel();
    dragState.justDragged = true; setTimeout(() => { dragState.justDragged = false; }, 0);
    ghost.remove(); hideSpot(box); (skip || from).classList.remove("dragging"); document.body.style.userSelect = "";
    onDrop(spot);
  }
  addEventListener("pointermove", move, { passive: false }); addEventListener("pointerup", up); addEventListener("pointercancel", up);
}

// Drag a card. A photo card dropped onto a claim goes inside it, as one of its photos (arrows to and from the card go).
// `rerender()` repaints the section when a drag ends without a drop.
export function startDrag(e, sec, c, rerender) {
  const card = e.currentTarget.closest(".claim");
  dragAround(e, card, { skip: card, into: c.fig === "image", onDrop: spot => {
    if (!spot) return rerender();
    if (spot.into) {
      const target = sec.claims.find(x => x.id === spot.into); if (!target) return rerender();
      return act(() => {
        (target.images ||= []).push(photoOf(c));
        sec.claims.splice(sec.claims.indexOf(c), 1);
        for (const x of allClaims(store.S)) if (x.from) x.from = x.from.filter(id => id !== c.id);
      });
    }
    act(() => placeCard(sec, c, spot));
  } });
}
// A photo card's picture and caption, as a photo inside a claim (and back: see media.js).
export function photoOf(c) {
  const p = { src: c.src };
  for (const k of ["thumb", "w", "h", "dw", "caption", "captionHtml"]) if (c[k] != null) p[k] = c[k];
  return p;
}
