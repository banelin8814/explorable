/* explorable layout audit. Runs in the page (check_layout.cjs injects it; it also works pasted into a console).
   window.__xpAudit() resolves to { findings, states }.

   It walks every figure through the states its controls can reach, and in each state looks for outlines that touch:
   two bordered boxes closer than GAP px (side by side or one above the other), or a bordered box sitting closer than
   GAP px inside another bordered box. Two outlines that touch read as one thick line, or as a box glued to the next. */
(function () {
  'use strict';
  var GAP = 4;            // px of air two separate outlines need at the least
  var SHARED = 8;         // px of shared span before two boxes count as facing each other
  var MAX_STATES = 240;   // per figure; past this, one control at a time plus a fixed sample

  function frames() { return new Promise(function (r) { requestAnimationFrame(function () { requestAnimationFrame(function () { setTimeout(r, 0); }); }); }); }
  function shown(el) {
    if (el.checkVisibility) return el.checkVisibility({ checkVisibilityCSS: true, checkOpacity: false });
    for (var n = el; n; n = n.parentElement) { if (n.hidden || getComputedStyle(n).display === 'none') return false; }
    return true;
  }
  // the visually-hidden pattern (a 1px clipped box, e.g. a table header kept for screen readers) is not on screen
  function clippedAway(el, stop) {
    for (var n = el.parentElement; n && n !== stop; n = n.parentElement) {
      var cs = getComputedStyle(n);
      if (cs.overflow !== 'visible' || cs.clipPath !== 'none') { var r = n.getBoundingClientRect(); if (r.width < 4 || r.height < 4) return true; }
    }
    return false;
  }
  // an absolutely placed layer (an overlay, a badge) sits on top on purpose
  function layered(el, stop) {
    for (var n = el; n && n !== stop; n = n.parentElement) if (/absolute|fixed|sticky/.test(getComputedStyle(n).position)) return true;
    return false;
  }
  function edge(cs, s) {
    return parseFloat(cs['border' + s + 'Width']) >= 0.5 && cs['border' + s + 'Style'] !== 'none' &&
      !/^transparent$|rgba\([^)]*,\s*0\)$/.test(cs['border' + s + 'Color']);
  }
  function boxed(el) {
    var cs = getComputedStyle(el);
    if (cs.display === 'inline' || cs.display === 'contents' || cs.display === 'none') return false;
    if (!(edge(cs, 'Top') && edge(cs, 'Right') && edge(cs, 'Bottom') && edge(cs, 'Left'))) return false;
    var r = el.getBoundingClientRect();
    return r.width >= 20 && r.height >= 12;
  }
  var STATE_CLS = /^(on|hot|dim|ok|bad|warn|green|red|amber|blue|flash|now|here|done|miss|part)$/;
  function desc(el) {
    var cls = (el.getAttribute('class') || '').trim().split(/\s+/).filter(function (c) { return c && !STATE_CLS.test(c); }).slice(0, 2).join('.');
    var t = (el.innerText || el.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 16);
    return el.tagName.toLowerCase() + (cls ? '.' + cls : '') + (t ? '「' + t + '」' : '');
  }
  function collect(root, skipFigs) {
    var list = [];
    if (root.nodeType === 1 && boxed(root) && shown(root)) list.push(root);
    root.querySelectorAll('*').forEach(function (el) {
      if (skipFigs && el.closest('.fig') && !el.classList.contains('fig')) return;
      if (shown(el) && boxed(el) && !clippedAway(el, root)) list.push(el);
    });
    list.root = root;
    return list;
  }
  function touching(list) {
    var out = [], R = list.map(function (e) { return e.getBoundingClientRect(); });
    for (var i = 0; i < list.length; i++) for (var j = i + 1; j < list.length; j++) {
      var a = list[i], b = list[j], ra = R[i], rb = R[j];
      if (a.contains(b) || b.contains(a)) {
        var outerFirst = a.contains(b), o = outerFirst ? ra : rb, n = outerFirst ? rb : ra;
        var d = Math.min(n.top - o.top, o.right - n.right, o.bottom - n.bottom, n.left - o.left);
        if (d > -1 && d < GAP) out.push({ kind: 'inside', a: outerFirst ? a : b, b: outerFirst ? b : a, gap: d });
        continue;
      }
      if (layered(a, list.root) || layered(b, list.root)) continue;
      var ox = Math.min(ra.right, rb.right) - Math.max(ra.left, rb.left);
      var oy = Math.min(ra.bottom, rb.bottom) - Math.max(ra.top, rb.top);
      if (ox >= SHARED && oy >= SHARED) out.push({ kind: 'overlap', a: a, b: b, gap: -Math.min(ox, oy) });
      else if (ox >= SHARED && -oy < GAP) out.push({ kind: 'stacked', a: ra.top <= rb.top ? a : b, b: ra.top <= rb.top ? b : a, gap: -oy });
      else if (oy >= SHARED && -ox < GAP) out.push({ kind: 'side by side', a: ra.left <= rb.left ? a : b, b: ra.left <= rb.left ? b : a, gap: -ox });
    }
    return out;
  }

  /* ---------- the states a figure's controls can reach ---------- */
  function pairs(str) {
    var o = {};
    (str || '').split(';').forEach(function (p) { var i = p.indexOf('='); if (i > 0) o[p.slice(0, i).trim()] = p.slice(i + 1).trim(); });
    return o;
  }
  function domains(fig) {
    var dom = {}, init = fig._fig.state;
    function add(k, v) { var d = dom[k] = dom[k] || []; if (!d.some(function (x) { return String(x) === String(v); })) d.push(v); }
    for (var k in init) add(k, init[k]);
    fig.querySelectorAll('.seg[data-var]').forEach(function (s) { s.querySelectorAll('button[data-val]').forEach(function (b) { add(s.dataset.var, b.dataset.val); }); });
    fig.querySelectorAll('[data-set]').forEach(function (n) { var p = pairs(n.dataset.set); for (var k in p) add(k, p[k]); });
    fig.querySelectorAll('[data-toggle]').forEach(function (n) { add(n.dataset.toggle, true); add(n.dataset.toggle, false); });
    fig.querySelectorAll('input[type="checkbox"][data-var]').forEach(function (n) { add(n.dataset.var, true); add(n.dataset.var, false); });
    fig.querySelectorAll('select[data-var]').forEach(function (n) { Array.prototype.forEach.call(n.options, function (o) { add(n.dataset.var, o.value); }); });
    fig.querySelectorAll('ol.steps[data-var]').forEach(function (ol) {
      var n = ol.querySelectorAll(':scope > li').length; for (var i = 1; i <= n; i++) add(ol.dataset.var, String(i));
    });
    var exprs = [];
    fig.querySelectorAll('[data-when]').forEach(function (n) { exprs.push(n.dataset.when); });
    fig.querySelectorAll('[data-cls]').forEach(function (n) { exprs.push(n.dataset.cls); });
    fig.querySelectorAll('input[type="range"][data-var]').forEach(function (n) {
      var k = n.dataset.var, lo = Number(n.min || 0), hi = Number(n.max || 100), step = Number(n.step) || 1;
      var snap = function (v) { return String(Math.min(hi, Math.max(lo, lo + Math.round((v - lo) / step) * step))); };
      add(k, snap(lo)); add(k, snap(hi)); add(k, snap((lo + hi) / 2));
      var re = new RegExp('(?:^|[^\\w-])' + k.replace(/[-]/g, '\\-') + '\\s*(<=|>=|<|>|=)\\s*(-?[\\d.]+)', 'g'), m;
      exprs.forEach(function (e) { while ((m = re.exec(e))) { var v = Number(m[2]); add(k, snap(v - step)); add(k, snap(v)); add(k, snap(v + step)); } });
    });
    for (var key in dom) if (dom[key].length < 2) delete dom[key];
    return dom;
  }
  function states(dom) {
    var keys = Object.keys(dom), total = keys.reduce(function (t, k) { return t * dom[k].length; }, 1), out = [];
    if (!keys.length) return [{}];
    if (total <= MAX_STATES) {
      (function rec(i, acc) {
        if (i === keys.length) { out.push(Object.assign({}, acc)); return; }
        dom[keys[i]].forEach(function (v) { acc[keys[i]] = v; rec(i + 1, acc); });
      })(0, {});
      return out;
    }
    keys.forEach(function (k) { dom[k].forEach(function (v) { var s = {}; s[k] = v; out.push(s); }); });
    var seed = 7;
    while (out.length < MAX_STATES) {
      var s = {};
      keys.forEach(function (k) { seed = (seed * 1103515245 + 12345) % 2147483648; s[k] = dom[k][seed % dom[k].length]; });
      out.push(s);
    }
    return out;
  }

  /* ---------- report ---------- */
  var found = {}, nStates = 0;
  function note(list, where, state) {
    touching(list).forEach(function (f) {
      var key = f.kind + '|' + desc(f.a) + '|' + desc(f.b);
      var rec = found[key];
      if (!rec) rec = found[key] = { kind: f.kind, a: desc(f.a), b: desc(f.b), gap: Math.round(f.gap * 10) / 10, where: where, state: state, count: 0 };
      rec.count++;
    });
  }
  function label(fig) {
    var sec = fig.closest('section[id]'), name = fig.querySelector('.fig-bar .name');
    return (sec ? '#' + sec.id + ' ' : '') + '「' + (name ? name.textContent.trim() : fig.dataset.kind || 'figure') + '」';
  }
  function diff(s, init) {
    return Object.keys(s).filter(function (k) { return String(s[k]) !== String(init[k]); }).map(function (k) { return k + '=' + s[k]; }).join('; ') || 'default';
  }
  async function show(el) {   // paged layout shows one section at a time
    var root = document.documentElement;
    if (!root.classList.contains('paged')) return function () {};
    var sec = el.closest('.page > .sec, .page > .head'); if (!sec || sec.classList.contains('pg-cur')) return function () {};
    var cur = Array.prototype.slice.call(document.querySelectorAll('.page > .pg-cur'));
    cur.forEach(function (c) { c.classList.remove('pg-cur'); }); sec.classList.add('pg-cur');
    await frames();
    return function () { sec.classList.remove('pg-cur'); cur.forEach(function (c) { c.classList.add('pg-cur'); }); };
  }
  function setDetails(scope, open) {
    var was = [];
    scope.querySelectorAll('details').forEach(function (d) { was.push([d, d.open]); d.open = open; });
    return function () { was.forEach(function (p) { p[0].open = p[1]; }); };
  }

  window.__xpAudit = async function () {
    found = {}; nStates = 0;
    var main = document.querySelector('main') || document.body;
    var figs = Array.prototype.slice.call(main.querySelectorAll('.fig'));
    for (var f = 0; f < figs.length; f++) {
      var fig = figs[f], back = await show(fig), where = label(fig);
      if (!fig._fig) { note(collect(fig), where, 'static'); nStates++; back(); continue; }
      var api = fig._fig, init = Object.assign({}, api.state), list = states(domains(fig));
      for (var pass = 0; pass < 2; pass++) {
        var undo = setDetails(fig, pass === 1);
        for (var i = 0; i < list.length; i++) {
          api.set(list[i]); await frames();
          note(collect(fig), where, diff(api.state, init) + (pass ? ' (details open)' : '')); nStates++;
        }
        undo();
      }
      api.set(init); await frames();
      back();
    }
    // everything outside the figures: notes, items, the recall cards in each of their faces
    var secs = Array.prototype.slice.call(main.querySelectorAll('.page > .sec, .page > .head'));
    if (!secs.length) secs = [main];
    async function outside(state) {
      for (var s = 0; s < secs.length; s++) {
        var back = await show(secs[s]);
        note(collect(secs[s], true), secs[s].id ? '#' + secs[s].id : 'page', state); nStates++;
        back();
      }
    }
    await outside('default');
    var undo = setDetails(main, true); await frames(); await outside('details open'); undo();
    main.querySelectorAll('.cards [data-act="show"]').forEach(function (b) { b.click(); });
    await frames(); await outside('cards: answer shown');
    for (var guard = 0; guard < 400; guard++) {
      var b = main.querySelector('.cards [data-act="show"]') || main.querySelector('.cards [data-act="miss"]');
      if (!b) break; b.click();
    }
    await frames(); await outside('cards: all graded');
    return { findings: Object.keys(found).map(function (k) { return found[k]; }), states: nStates };
  };
})();
