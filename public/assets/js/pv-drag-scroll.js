/*
 * Hand-swipe (mouse drag) for every horizontal carousel on the site.
 *
 * Phones and laptop touchpads already scroll overflow-x containers natively;
 * a mouse cannot. This lets a mouse grab any horizontally scrollable element
 * (overflow-x: auto/scroll that actually overflows) and drag it. On release it
 * glides with the flick speed and, when the carousel uses scroll-snap, settles
 * on the nearest card (at least one card if the drag was a real swipe).
 *
 * Opt out on an element (and everything inside it) with data-no-drag.
 * Carousels that move with transforms (e.g. the doctor-talks track) handle
 * their own swipes and are not touched by this script.
 */
(function () {
  'use strict';
  if (window.__pvDragScroll) return;
  window.__pvDragScroll = true;

  var THRESHOLD = 6;      // px before a press becomes a drag
  var SWIPE_MIN = 40;     // px drag that always moves at least one card
  var suppressClickUntil = 0;
  var st = null;

  var css = document.createElement('style');
  css.textContent =
    '.pv-drag-scroll{cursor:grab}' +
    '.pv-dragging,.pv-dragging *{cursor:grabbing!important;user-select:none!important;-webkit-user-select:none!important}';
  document.head.appendChild(css);

  function isScroller(el) {
    var s = getComputedStyle(el);
    return (s.overflowX === 'auto' || s.overflowX === 'scroll') && el.scrollWidth > el.clientWidth + 2;
  }

  function findScroller(el) {
    for (; el && el.nodeType === 1 && el !== document.body && el !== document.documentElement; el = el.parentElement) {
      if (el.hasAttribute('data-no-drag')) return null;
      if (isScroller(el)) return el;
    }
    return null;
  }

  // Scroll positions at which each child would be snapped.
  function snapPoints(el) {
    var pts = [];
    var er = el.getBoundingClientRect();
    var cs = getComputedStyle(el);
    var padL = parseFloat(cs.scrollPaddingLeft) || 0;
    var padR = parseFloat(cs.scrollPaddingRight) || 0;
    var max = el.scrollWidth - el.clientWidth;
    for (var i = 0; i < el.children.length; i++) {
      var c = el.children[i];
      var s = getComputedStyle(c);
      if (s.display === 'none' || s.position === 'absolute' || s.position === 'fixed') continue;
      var align = (s.scrollSnapAlign || 'none').split(' ').pop();
      if (align === 'none') continue;
      var r = c.getBoundingClientRect();
      if (!r.width) continue;
      var left = r.left - er.left - el.clientLeft + el.scrollLeft;
      var x = align === 'center' ? left + r.width / 2 - el.clientWidth / 2
            : align === 'end'    ? left + r.width - el.clientWidth + padR
            :                      left - padL;
      pts.push(Math.max(0, Math.min(max, Math.round(x))));
    }
    return pts.sort(function (a, b) { return a - b; });
  }

  function nearest(pts, x) {
    var best = pts[0];
    for (var i = 1; i < pts.length; i++) if (Math.abs(pts[i] - x) < Math.abs(best - x)) best = pts[i];
    return best;
  }

  function restoreAfterScroll(el, snap, behavior) {
    var done = false;
    function restore() {
      if (done) return;
      done = true;
      el.removeEventListener('scrollend', restore);
      el.style.scrollSnapType = snap;
      el.style.scrollBehavior = behavior;
    }
    el.addEventListener('scrollend', restore);
    setTimeout(restore, 900);
  }

  document.addEventListener('pointerdown', function (e) {
    if (e.pointerType !== 'mouse' || e.button !== 0) return;
    var t = e.target;
    if (!t.closest || t.closest('input,textarea,select,option,[contenteditable="true"],[data-no-drag]')) return;
    // leave a video's own control bar (seek / volume) alone
    if (t.tagName === 'VIDEO' && t.controls) {
      var vr = t.getBoundingClientRect();
      if (e.clientY > vr.bottom - 56) return;
    }
    var el = findScroller(t);
    if (!el) return;
    st = { el: el, id: e.pointerId, x: e.clientX, y: e.clientY, sl: el.scrollLeft, on: false, hist: [] };
  }, true);

  document.addEventListener('pointermove', function (e) {
    if (!st || e.pointerId !== st.id) return;
    var dx = e.clientX - st.x;
    var dy = e.clientY - st.y;
    if (!st.on) {
      if (Math.abs(dx) < THRESHOLD) {
        if (Math.abs(dy) > THRESHOLD) st = null; // vertical intent: let the page behave normally
        return;
      }
      var el = st.el;
      st.on = true;
      st.hadSnap = getComputedStyle(el).scrollSnapType !== 'none';
      st.snap = el.style.scrollSnapType;
      st.behavior = el.style.scrollBehavior;
      el.style.scrollSnapType = 'none';
      el.style.scrollBehavior = 'auto';
      document.documentElement.classList.add('pv-dragging');
      el.dispatchEvent(new CustomEvent('pv:dragstart', { bubbles: true }));
    }
    st.el.scrollLeft = st.sl - dx;
    st.hist.push([performance.now(), e.clientX]);
    if (st.hist.length > 6) st.hist.shift();
    e.preventDefault();
  }, { passive: false });

  function end(e) {
    if (!st || (e && e.pointerId !== st.id)) return;
    var s = st;
    st = null;
    if (!s.on) return;
    var el = s.el;
    document.documentElement.classList.remove('pv-dragging');
    suppressClickUntil = performance.now() + 400;

    var v = 0; // px per ms, positive = pointer moving right
    var h = s.hist;
    if (h.length > 1) {
      var a = h[0], b = h[h.length - 1];
      if (performance.now() - b[0] < 100 && b[0] > a[0]) v = (b[1] - a[1]) / (b[0] - a[0]);
    }
    var dx = (e ? e.clientX : s.x) - s.x;
    var dest;
    var pts = s.hadSnap ? snapPoints(el) : [];
    if (pts.length) {
      dest = nearest(pts, el.scrollLeft - v * 120);
      if (Math.abs(dx) >= SWIPE_MIN && Math.abs(dest - s.sl) < 2) {
        var i;
        if (dx < 0) { for (i = 0; i < pts.length; i++) if (pts[i] > s.sl + 2) { dest = pts[i]; break; } }
        else        { for (i = pts.length - 1; i >= 0; i--) if (pts[i] < s.sl - 2) { dest = pts[i]; break; } }
      }
    } else {
      dest = el.scrollLeft - v * 250;
    }
    restoreAfterScroll(el, s.snap, s.behavior);
    el.scrollTo({ left: dest, behavior: 'smooth' });
    el.dispatchEvent(new CustomEvent('pv:dragend', { bubbles: true }));
  }
  document.addEventListener('pointerup', end, true);
  document.addEventListener('pointercancel', end, true);

  // A drag must not also open the card / link it started on.
  document.addEventListener('click', function (e) {
    if (performance.now() < suppressClickUntil) {
      suppressClickUntil = 0;
      e.preventDefault();
      e.stopPropagation();
    }
  }, true);

  // Browsers start a native image/link drag on mouse-down-and-move; stop that inside carousels.
  document.addEventListener('dragstart', function (e) {
    if (findScroller(e.target)) e.preventDefault();
  }, true);

  // Show a grab cursor over draggable carousels.
  document.addEventListener('mouseover', function (e) {
    if (st) return;
    var el = findScroller(e.target);
    if (el && !el.classList.contains('pv-drag-scroll')) el.classList.add('pv-drag-scroll');
  }, { passive: true });
})();
