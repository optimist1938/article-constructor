// Phones and tablets: something that can be dragged (a card by its number, a source chip, a section in the list, a
// picture) is picked up by holding it a moment, then dragging. A quick swipe over it scrolls the page and a tap taps,
// as anywhere else. A mouse or a pen is not affected: only touches go through here (see also the (pointer:coarse)
// rules in css/base.css).
//
// How: a touch on a drag handle is held back from the handle; if the finger stays put for HOLD ms, the touch is handed
// to the handle (a pointerdown at the same place), which starts its usual drag, and the page stops scrolling until
// the finger lifts. A touch that moves first is a scroll, and one that lifts first is a tap.
(() => {
  const SRC = ".num, .cite, .ritem, .fpic, .fpicwrap, .cimgpic";
  const SKIP = ".pgrip, .penl, .rdel, .radd, .cite-edit, input, textarea, select, [contenteditable='true']";
  const HOLD = 380, SLOP = 8;
  const ours = new WeakSet();
  let wait = null, held = null, eatClick = 0;

  const stop = () => { if (wait) { clearTimeout(wait.t); wait = null; } };
  addEventListener("pointerdown", e => {
    if (e.pointerType !== "touch" || ours.has(e)) return;
    const el = e.target.closest?.(SRC);
    if (!el || e.target.closest(SKIP)) return;
    e.stopPropagation();   // the handle hears of this touch only if it turns into a hold
    stop();
    const w = { el, target: e.target, x: e.clientX, y: e.clientY, id: e.pointerId };
    w.t = setTimeout(() => {
      if (wait !== w) return;
      wait = null; held = w;
      el.classList.add("touch-held"); navigator.vibrate?.(10);
      const down = new PointerEvent("pointerdown", { bubbles: true, cancelable: true, composed: true, clientX: w.x, clientY: w.y,
        screenX: e.screenX, screenY: e.screenY, pointerId: w.id, pointerType: "touch", isPrimary: e.isPrimary, button: 0, buttons: 1 });
      ours.add(down); w.target.dispatchEvent(down);
    }, HOLD);
    wait = w;
  }, true);
  addEventListener("pointermove", e => {
    if (wait && e.pointerId === wait.id && Math.hypot(e.clientX - wait.x, e.clientY - wait.y) > SLOP) stop();
  }, true);
  const end = e => {
    if (wait && e.pointerId === wait.id) stop();
    if (held && e.pointerId === held.id) { held.el.classList.remove("touch-held"); held = null; eatClick = Date.now(); }
  };
  addEventListener("pointerup", end, true);
  addEventListener("pointercancel", end, true);
  // While something is held, the finger drags it and does not scroll the page.
  addEventListener("touchmove", e => { if (held && e.cancelable) e.preventDefault(); }, { capture: true, passive: false });
  // A hold is not also a tap (which on a card's number would start drawing arrows), nor a long-press menu.
  addEventListener("click", e => { if (Date.now() - eatClick < 500) { eatClick = 0; e.stopPropagation(); e.preventDefault(); } }, true);
  addEventListener("contextmenu", e => { if (wait || held) e.preventDefault(); }, true);
})();
