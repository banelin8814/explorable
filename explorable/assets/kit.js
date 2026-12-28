/*!
MIT License

Copyright (c) 2026 Explorable contributors

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
*/
/* explorable kit. One small idea: every figure owns a bag of state, controls write to it,
   and elements declare (in data attributes) how they react. See references/components.md. */
(function () {
  'use strict';
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };
  var DOC = document.documentElement.dataset.doc || 'doc';
  function scoped(prefix) {  // localStorage can be missing or throw (private mode, blocked); every access is guarded
    return {
      get: function (k) { try { return JSON.parse(localStorage.getItem(prefix + k)); } catch (e) { return null; } },
      set: function (k, v) { try { localStorage.setItem(prefix + k, JSON.stringify(v)); } catch (e) {} }
    };
  }
  var store = scoped('xp:' + DOC + ':');  // per article: figure state, card grades, theme, reading position
  var pref = scoped('xp:pref:');          // per reader, shared by every article: text size
  var MQ = '(max-width: 720px), (max-height: 480px) and (max-width: 1024px)';  // paged layout (phones, short windows); keep in step with "PAGED" in base.css
  var root = document.documentElement;
  var pager = null;                       // set by Pager(); null until then
  var paint = null;                       // set by Chrome(): redraws the read bar
  var relayout = function () {};          // set by Layout(): re-measure the reader's font size and the contents column
  var rescan = function () {};            // set by Scrollers(): look for new scrollable boxes (a card was redrawn)
  function jumpTo(y) { try { window.scrollTo({ top: y, left: 0, behavior: 'instant' }); } catch (e) { window.scrollTo(0, y); } }

  /* ---------- expressions: "a=1 & b!=x | c<300", "k=a,b" means k is a or b, "k" / "!k" test truthiness ---------- */
  function truthy(v) { return !(v === undefined || v === null || v === false || v === '' || v === '0' || v === 'false' || v === 0); }
  function clause(c, s) {
    c = c.trim();
    if (!c) return true;
    var m = c.match(/^(!)?\s*([\w-]+)\s*(?:(!=|<=|>=|=|<|>)\s*(.+))?$/);
    if (!m) { console.warn('[explorable] bad expression:', c); return false; }
    var v = s[m[2]];
    if (!m[3]) return m[1] ? !truthy(v) : truthy(v);
    var rhs = m[4].trim();
    if (m[3] === '=' || m[3] === '!=') {
      var hit = rhs.split(',').some(function (x) { return String(v) === x.trim(); });
      return m[3] === '=' ? hit : !hit;
    }
    var a = Number(v), b = Number(rhs);
    return m[3] === '<' ? a < b : m[3] === '<=' ? a <= b : m[3] === '>' ? a > b : a >= b;
  }
  function test(expr, s) {
    return expr.split('|').some(function (or) { return or.split('&').every(function (c) { return clause(c, s); }); });
  }
  function parsePairs(str) {
    var o = {};
    (str || '').split(';').forEach(function (p) {
      var i = p.indexOf('=');
      if (i > 0) o[p.slice(0, i).trim()] = p.slice(i + 1).trim();
    });
    return o;
  }

  /* ---------- figures ---------- */
  function Fig(el) {
    var state = parsePairs(el.dataset.state);
    var persist = el.dataset.persist;
    if (persist) { var saved = store.get('fig:' + persist); if (saved) for (var k in saved) state[k] = saved[k]; }

    function count(prefix) {
      var n = 0;
      for (var k in state) if (k.indexOf(prefix) === 0 && truthy(state[k])) n++;
      return n;
    }
    function out(expr) {
      var m = expr.match(/^count\(([\w-]+)\)$/);
      if (m) return count(m[1]);
      m = expr.match(/^left\(([\w-]+)\s*:\s*(\d+)\)$/);
      if (m) return Number(m[2]) - count(m[1]);
      return state[expr] === undefined ? '' : state[expr];
    }
    function set(patch) {
      for (var k in patch) state[k] = patch[k];
      if (persist) store.set('fig:' + persist, state);
      render();
    }

    // segmented controls
    $$('.seg[data-var]', el).forEach(function (seg) {
      var key = seg.dataset.var, btns = $$('button[data-val]', seg);
      if (state[key] === undefined && btns[0]) state[key] = btns[0].dataset.val;
      btns.forEach(function (b) {
        b.type = 'button';
        b.addEventListener('click', function () { var p = {}; p[key] = b.dataset.val; set(p); });
      });
    });
    // anything with data-set="k=v; k2=v2" or data-toggle="k"
    $$('[data-set], [data-toggle]', el).forEach(function (n) {
      if (n.tagName !== 'BUTTON') {
        n.setAttribute('role', 'button'); n.tabIndex = 0;
        n.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); n.click(); } });
      } else n.type = 'button';
      n.addEventListener('click', function () {
        if (n.dataset.toggle) { var p = {}; p[n.dataset.toggle] = !truthy(state[n.dataset.toggle]); set(p); }
        else set(parsePairs(n.dataset.set));
      });
    });
    // inputs
    $$('input[data-var], select[data-var]', el).forEach(function (inp) {
      var key = inp.dataset.var, box = inp.type === 'checkbox';
      if (state[key] === undefined) state[key] = box ? inp.checked : inp.value;
      inp.addEventListener(box || inp.tagName === 'SELECT' ? 'change' : 'input', function () {
        var p = {}; p[key] = box ? inp.checked : inp.value; set(p);
      });
    });
    // stepper sugar: <ol class="steps" data-var="step"><li data-title="…">…</li></ol>
    $$('ol.steps[data-var]', el).forEach(function (ol) {
      var key = ol.dataset.var, items = $$(':scope > li', ol);
      if (state[key] === undefined) state[key] = '1';
      var nav = document.createElement('div'); nav.className = 'step-nav';
      var prev = document.createElement('button'), next = document.createElement('button'), pills = document.createElement('div');
      prev.className = next.className = 'arrow'; prev.type = next.type = 'button';
      prev.textContent = '‹'; next.textContent = '›';
      prev.setAttribute('aria-label', '上一步'); next.setAttribute('aria-label', '下一步');
      pills.className = 'pills';
      function go(i) { var p = {}; p[key] = String(Math.max(1, Math.min(items.length, i))); set(p); }
      items.forEach(function (li, i) {
        var b = document.createElement('button'); b.type = 'button';
        b.innerHTML = (i + 1) + '<span>　' + (li.dataset.title || '') + '</span>';
        b.dataset.i = i + 1;
        b.addEventListener('click', function () { go(i + 1); });
        pills.appendChild(b);
        li.setAttribute('data-when', key + '=' + (i + 1));
      });
      prev.addEventListener('click', function () { go(Number(state[key]) - 1); });
      next.addEventListener('click', function () { go(Number(state[key]) + 1); });
      nav.appendChild(prev); nav.appendChild(pills); nav.appendChild(next);
      ol.parentNode.insertBefore(nav, ol);
      nav.addEventListener('keydown', function (e) {
        if (e.key === 'ArrowRight') { go(Number(state[key]) + 1); e.preventDefault(); }
        if (e.key === 'ArrowLeft') { go(Number(state[key]) - 1); e.preventDefault(); }
      });
      ol._sync = function () {
        var cur = Number(state[key]);
        $$('button', pills).forEach(function (b) { b.setAttribute('aria-pressed', String(Number(b.dataset.i) === cur)); });
        prev.disabled = cur <= 1; next.disabled = cur >= items.length;
      };
    });

    // a board (filterable details.item): when the filters hide every item, say so, unless the author wrote their own [data-empty] line
    var boardItems = $$('details.item[data-when]', el), empty = null;
    if (boardItems.length && !$('[data-empty]', el)) {
      var lastItem = boardItems[boardItems.length - 1];
      empty = node('p', 'note board-empty', '這個組合沒有項目，換一個篩選看看。'); empty.hidden = true;
      lastItem.parentNode.insertBefore(empty, lastItem.nextSibling);
    }
    function render() {
      $$('[data-when]', el).forEach(function (n) { n.hidden = !test(n.dataset.when, state); });
      if (empty) empty.hidden = boardItems.some(function (n) { return !n.hidden; });
      $$('[data-cls]', el).forEach(function (n) {
        n.dataset.cls.split(';').forEach(function (rule) {
          var i = rule.indexOf(':'); if (i < 0) return;
          var on = test(rule.slice(i + 1), state);
          rule.slice(0, i).trim().split(/\s+/).forEach(function (c) { if (c) n.classList.toggle(c, on); });
        });
      });
      $$('[data-out]', el).forEach(function (n) { n.textContent = out(n.dataset.out); });
      $$('[data-meter]', el).forEach(function (n) {
        var m = n.dataset.meter.split('/'); n.style.setProperty('--p', count(m[0].trim()) / Number(m[1]));
      });
      $$('.seg[data-var]', el).forEach(function (seg) {
        $$('button[data-val]', seg).forEach(function (b) { b.setAttribute('aria-pressed', String(String(state[seg.dataset.var]) === b.dataset.val)); });
      });
      $$('[data-set]', el).forEach(function (n) {
        var p = parsePairs(n.dataset.set), on = true;
        for (var k in p) if (String(state[k]) !== p[k]) on = false;
        n.setAttribute('aria-pressed', String(on));
      });
      $$('[data-toggle]', el).forEach(function (n) { n.setAttribute('aria-pressed', String(truthy(state[n.dataset.toggle]))); });
      $$('input[data-var], select[data-var]', el).forEach(function (inp) {
        if (inp.type === 'checkbox') inp.checked = truthy(state[inp.dataset.var]); else inp.value = state[inp.dataset.var];
      });
      $$('ol.steps[data-var]', el).forEach(function (ol) { ol._sync(); });
      for (var k in state) { var num = Number(state[k]); if (state[k] !== '' && typeof state[k] !== 'boolean' && !isNaN(num)) el.style.setProperty('--v-' + k, num); }
      $$('[data-count]', el).forEach(function (n) {
        n.textContent = $$(n.dataset.count, el).filter(function (x) { return !x.closest('[hidden]'); }).length;
      });
      el.dispatchEvent(new CustomEvent('fig:change', { detail: state }));
    }
    el._fig = { state: state, set: set, render: render };
    render();
  }

  /* ---------- recall cards (self-graded, one at a time) ---------- */
  var grades = store.get('cards') || {};
  var decks = [];
  /* scroll to an element and flash it. On the phone layout the element may be on another page: switch to it first. */
  function reveal(t) {
    if (pager) pager.ensure(t);
    // far away (e.g. from the final review back to section 2): jump, because a smooth scroll that long takes seconds;
    // near: 'auto' follows the CSS (smooth on wide screens, instant in the paged layout)
    var far = Math.abs(t.getBoundingClientRect().top) > 2 * window.innerHeight;
    try { t.scrollIntoView({ block: 'start', behavior: far ? 'instant' : 'auto' }); } catch (e) { t.scrollIntoView(true); }
    t.classList.remove('flash'); void t.offsetWidth; t.classList.add('flash');
  }
  function allCards() {
    var out = [];
    decks.forEach(function (d) {
      d.cards.forEach(function (c) {
        out.push({ id: c.key ? DOC + ':' + c.key : null, key: c.key, section: d.secId, q: c.q, a: c.a, ref: c.ref });
      });
    });
    return out;
  }
  function Deck(el, idx) {
    var sec = el.closest('.sec'), secId = sec ? sec.id : 'sec' + idx;
    var defRef = el.dataset.ref || (sec ? '#' + sec.id : '');
    var cards = $$('.card', el).map(function (c, i) {
      var key = c.dataset.id || null;  // read before innerHTML is replaced below
      return { id: key || secId + ':' + i, key: key, q: $('.q', c).innerHTML, a: $('.a', c).innerHTML, ref: c.dataset.ref || defRef, plain: $('.q', c).textContent };
    });
    var cur = 0, shown = false, redo = null;
    el.innerHTML = '<div class="cards-bar"><span>確認理解</span><span class="dots"></span></div><div class="cards-body"></div>';
    var dots = $('.dots', el), body = $('.cards-body', el);
    var self = { el: el, secId: secId, cards: cards, draw: draw, restart: function (only) { redo = only || null; cur = first(); shown = false; draw(); } };

    function queue() { return redo ? cards.filter(function (c) { return redo.indexOf(c.id) >= 0; }) : cards; }
    function first() { var q = queue(); for (var i = 0; i < q.length; i++) if (!grades[q[i].id] || redo) return cards.indexOf(q[i]); return -1; }
    function nextAfter(i) {
      var q = queue();
      for (var j = 0; j < q.length; j++) { var k = cards.indexOf(q[j]); if (k > i && (redo || !grades[q[j].id])) return k; }
      return -1;
    }
    function jump(ref) { var t = ref && $(ref); if (t) reveal(t); }
    function draw() {
      dots.innerHTML = cards.map(function (c, i) { return '<i class="' + (grades[c.id] || '') + (i === cur ? ' now' : '') + '"></i>'; }).join('');
      if (cur < 0) {
        var missed = cards.filter(function (c) { return grades[c.id] === 'miss'; });
        var ok = cards.length - missed.length;
        body.innerHTML = '<div class="cards-done"><p>這段 ' + cards.length + ' 題，你記得 <b>' + ok + '</b> 題。' +
          (missed.length ? '下面是沒記住的，回去看一眼再重做。' : '') + '</p>' +
          (missed.length ? '<ul>' + missed.map(function (c) { return '<li><span>' + c.q + '</span><a href="' + c.ref + '" data-jump="' + c.ref + '">回去重讀</a></li>'; }).join('') + '</ul>' : '') +
          '<div class="card-actions">' + (missed.length ? '<button class="btn primary" data-act="redo-miss">重做沒記住的</button>' : '') +
          '<button class="btn quiet" data-act="redo-all">全部重做</button></div></div>';
      } else {
        var c = cards[cur];
        body.innerHTML = '<div class="card"><p class="q">' + c.q + '</p>' +
          (shown ? '<div class="a">' + c.a + '</div><div class="card-actions"><span class="say">跟你心裡的答案比一下：</span>' +
            '<button class="btn primary" data-act="ok">記得</button><button class="btn" data-act="miss">沒記住</button></div>'
            : '<div class="card-actions"><button class="btn primary" data-act="show">想好了，看答案</button></div>') + '</div>';
      }
      refreshReview(); rescan();
    }
    body.addEventListener('click', function (e) {
      var j = e.target.closest('[data-jump]');
      if (j) { e.preventDefault(); jump(j.dataset.jump); return; }
      var b = e.target.closest('[data-act]'); if (!b) return;
      var act = b.dataset.act;
      if (act === 'show') { shown = true; draw(); var f = $('[data-act="ok"]', body); if (f) f.focus(); return; }
      if (act === 'ok' || act === 'miss') {
        grades[cards[cur].id] = act; store.set('cards', grades);
        if (redo) redo = redo.filter(function (id) { return id !== cards[cur].id; });
        var emptied = redo && !redo.length;
        cur = emptied ? -1 : nextAfter(cur);
        if (cur < 0 && !emptied) cur = first();
        if (cur < 0) redo = null;
        shown = false; draw();
        var n = $('[data-act]', body); if (n) n.focus();
        return;
      }
      if (act === 'redo-miss') self.restart(cards.filter(function (c) { return grades[c.id] === 'miss'; }).map(function (c) { return c.id; }));
      if (act === 'redo-all') { cards.forEach(function (c) { delete grades[c.id]; }); store.set('cards', grades); redo = null; cur = 0; shown = false; draw(); }
    });
    cur = first();
    decks.push(self);
    return self;
  }

  function refreshReview() {
    var all = [], ok = 0, missed = [], done = 0;
    decks.forEach(function (d) {
      var s = { ok: 0, miss: 0 };
      d.cards.forEach(function (c) {
        all.push(c);
        if (grades[c.id]) { done++; s[grades[c.id]]++; }
        if (grades[c.id] === 'ok') ok++;
        if (grades[c.id] === 'miss') missed.push(c);
      });
      $$('.toc a[href="#' + d.secId + '"], .pg-list a[href="#' + d.secId + '"]').forEach(function (link) {
        link.classList.toggle('miss', s.miss > 0);
        link.classList.toggle('done', s.miss === 0 && s.ok === d.cards.length);
        link.classList.toggle('part', s.miss === 0 && s.ok > 0 && s.ok < d.cards.length);
      });
    });
    var box = $('#review-body'); if (!box) return;
    if (!all.length) { box.innerHTML = ''; return; }
    box.innerHTML = '<div class="tally"><b>' + ok + ' / ' + all.length + '</b><span>題記得' +
      (done < all.length ? '，還有 ' + (all.length - done) + ' 題沒做' : '') + '</span></div>' +
      (missed.length ? '<p>沒記住的 ' + missed.length + ' 題。每題右邊的連結會帶你回到講這件事的段落：</p><ul>' +
        missed.map(function (c) { return '<li><span>' + c.q + '</span><a href="' + c.ref + '">回去重讀</a></li>'; }).join('') + '</ul>'
        : (done === all.length ? '<p>全部記得。過幾天再打開這份文件重做一次，才知道是真的懂了還是剛讀完的印象。</p>' : '<p>往上找到還沒做的「確認理解」，做完這裡會更新。</p>')) +
      '<div class="card-actions"><button class="btn" id="review-reset">清除作答紀錄，全部重做</button></div>';
    $('#review-reset').addEventListener('click', function () {
      grades = {}; store.set('cards', grades);
      decks.forEach(function (d) { d.restart(); });
    });
  }

  /* ---------- glossary popovers ---------- */
  function Terms() {
    var data = {};
    var src = $('#glossary');
    if (src) { try { data = JSON.parse(src.textContent); } catch (e) { console.warn('[explorable] glossary JSON is invalid'); } }
    var pop = document.createElement('div'); pop.className = 'pop'; pop.hidden = true; pop.setAttribute('role', 'tooltip');
    document.body.appendChild(pop);
    var owner = null, pinned = false;
    function show(t, pin) {
      var key = t.dataset.k || t.textContent.trim(), def = data[key];
      if (!def) return;
      pop.innerHTML = '<b></b><span></span>'; pop.firstChild.textContent = key; pop.lastChild.textContent = def;
      pop.hidden = false;
      var r = t.getBoundingClientRect(), w = Math.min(320, window.innerWidth - 24);
      pop.style.width = w + 'px';
      var left = Math.max(12, Math.min(r.left, window.innerWidth - w - 12));
      pop.style.left = (left + window.scrollX) + 'px';
      var top = r.bottom + 8, floor = window.innerHeight - 8 - (pager && pager.active() ? pager.barHeight() : 0);
      if (top + pop.offsetHeight > floor && r.top - pop.offsetHeight - 8 > 0) top = r.top - pop.offsetHeight - 8;
      if (pager && pager.active() && top + pop.offsetHeight > floor) top = Math.max(8, floor - pop.offsetHeight);
      pop.style.top = (top + window.scrollY) + 'px';
      if (owner) owner.setAttribute('aria-expanded', 'false');
      owner = t; pinned = !!pin; t.setAttribute('aria-expanded', 'true');
    }
    function hide() { pop.hidden = true; if (owner) owner.setAttribute('aria-expanded', 'false'); owner = null; pinned = false; }
    $$('.t').forEach(function (t) {
      t.tabIndex = 0; t.setAttribute('role', 'button'); t.setAttribute('aria-expanded', 'false');
      t.addEventListener('mouseenter', function () { if (!pinned) show(t, false); });
      t.addEventListener('mouseleave', function () { if (!pinned) hide(); });
      t.addEventListener('click', function (e) { e.stopPropagation(); if (owner === t && pinned) hide(); else show(t, true); });
      t.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); t.click(); } });
    });
    document.addEventListener('click', function (e) { if (!pop.contains(e.target)) hide(); });
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape') hide(); });
    window.addEventListener('resize', hide);
  }

  /* ---------- text size, reader's default font size, contents column ----------
     Three levels s / m / l (xp:pref:fs, shared by every article and by both layouts). base.css turns the level into --z and --zf;
     this file only sets html[data-fs] and --ux (the reader's default font size / 16, so a browser or system "bigger text"
     setting is not overridden by our px-based sizes). The Aa button of the wide layout is .fs-btn; the paged layout has its own
     in the bottom bar (Pager). Both repaint through fsViews. */
  var LV = ['s', 'm', 'l'], LVNAME = { s: '小', m: '中', l: '大' };
  var fs = pref.get('fs'); if (LV.indexOf(fs) < 0) fs = 'm';
  var fsViews = [];
  function keepAnchor(fn) {  // run fn (which reflows the page), then put the block that was at the top of the screen back there
    var main = $('main.page'), a = null, off = 0;
    if (main) {
      var els = $$('.head, .sec > *, .foot', main);
      for (var i = 0; i < els.length; i++) {
        var r = els[i].getBoundingClientRect();
        if (r.height > 0 && r.bottom > 4) { a = els[i]; off = r.top; break; }
      }
    }
    fn();
    for (var k = 0; a && k < 3; k++) {  // iterate: engines disagree on whether rects inside a zoomed box are zoomed
      var d = a.getBoundingClientRect().top - off;
      if (Math.abs(d) < 0.5) break;
      jumpTo(Math.max(0, window.scrollY + d));
    }
  }
  function setFs(v) {
    fs = v; root.setAttribute('data-fs', fs); pref.set('fs', fs);
    fsViews.forEach(function (f) { f(); });
    relayout();
  }
  function cycleFs() { keepAnchor(function () { setFs(LV[(LV.indexOf(fs) + 1) % LV.length]); }); }
  function Layout() {
    root.setAttribute('data-fs', fs);
    var btn = $('.fs-btn'), lab = btn && $('small', btn);
    if (btn) {
      var paintBtn = function () { if (lab) lab.textContent = LVNAME[fs]; btn.setAttribute('aria-label', '字級：' + LVNAME[fs] + '，點一下切換'); };
      fsViews.push(paintBtn); paintBtn();
      btn.addEventListener('click', cycleFs);
    }
    var cs = getComputedStyle(root), ux = parseFloat(root.style.getPropertyValue('--ux')) || 1, hasToc = !!$('.toc a'), tick = 0;
    function measure() {
      var px = parseFloat(cs.fontSize) || 16, u = Math.max(0.75, Math.min(2, px / 16));
      if (Math.abs(u - ux) > 0.002) { ux = u; root.style.setProperty('--ux', String(u)); }
      // the contents column sits beside the page: show it only when page (wide x zoom) plus the column fit
      var need = (parseFloat(cs.getPropertyValue('--wide')) || 900) * (parseFloat(cs.getPropertyValue('--zl')) || 1) * ux + 384;
      root.classList.toggle('toc-on', hasToc && window.innerWidth >= need && !(pager && pager.active()));
    }
    relayout = measure;
    function soon() { if (!tick) tick = requestAnimationFrame(function () { tick = 0; measure(); }); }
    window.addEventListener('resize', soon);
    window.addEventListener('pageshow', soon);
    document.addEventListener('visibilitychange', function () { if (!document.hidden) soon(); });
    measure();
  }

  /* ---------- tables ----------
     Each .sec table is wrapped: <div class="tbl" data-mode data-n><div class="tbl-sc"><table>. Mode "scroll" (class="wide",
     rowspan / colspan, no header row, or more than 5 columns) keeps the table shape and scrolls inside its box. Mode "stack"
     (everything else) is an ordinary table while it is wide; base.css turns every row into a block below ~600px of the
     wrapper's own width, and the data-label written here puts the column name in front of each cell. Numeric columns get .num
     (right-aligned, tabular figures); cells with a formula get .mx (never wrapped, so a formula is never cut). */
  function Tables() {
    var NUM = /^[~≈<>≥≤±+\-−–$¥€]?\s*\d[\d,.\s]*\s*(%|‰|×|倍|個|元|萬|億|[a-zA-Zµμ]{0,3}(\/[a-zA-Z]+)?)?\s*$/;
    function txt(c) { return c.textContent.replace(/\s+/g, ' ').trim(); }
    $$('.sec table').forEach(function (t) {
      if (t.closest('.tbl') || t.closest('.canvas')) return;
      var wrap = document.createElement('div'), sc = document.createElement('div');
      wrap.className = 'tbl' + (t.classList.contains('wide') ? ' wide' : ''); sc.className = 'tbl-sc';
      t.parentNode.insertBefore(wrap, t); wrap.appendChild(sc); sc.appendChild(t);
      var allRows = $$('tr', t), hr = t.tHead && t.tHead.rows[0] ? t.tHead.rows[0] : null;
      if (!hr && allRows[0] && $$(':scope > *', allRows[0]).every(function (c) { return c.tagName === 'TH'; })) hr = allRows[0];
      var body = allRows.filter(function (r) { return r !== hr; });
      var heads = hr ? $$(':scope > *', hr).map(txt) : [];
      var n = heads.length || (body[0] ? body[0].cells.length : 0);
      var scroll = t.classList.contains('wide') || !!t.querySelector('[rowspan], [colspan]') || !hr || n > 5 || n < 2;
      wrap.setAttribute('data-mode', scroll ? 'scroll' : 'stack'); wrap.setAttribute('data-n', String(n));
      var numeric = [];
      for (var i = 1; i < n; i++) {
        var cells = body.map(function (r) { return r.cells[i]; }).filter(function (c) { return c && txt(c) && !c.querySelector('math'); });
        var hits = cells.filter(function (c) { return NUM.test(txt(c)); }).length;
        numeric[i] = cells.length >= 2 && hits / cells.length >= 0.75;
      }
      allRows.forEach(function (r) {
        $$(':scope > *', r).forEach(function (c, i) {
          if (c.querySelector('math')) c.classList.add('mx');
          if (numeric[i]) c.classList.add('num');
          if (!scroll && r !== hr && heads[i] && i > 0) c.setAttribute('data-label', heads[i]);
        });
      });
      if (!scroll) {  // display: block on table parts drops the table semantics in some browsers: say it explicitly
        t.setAttribute('role', 'table');
        allRows.forEach(function (r) {
          r.setAttribute('role', 'row');
          $$(':scope > *', r).forEach(function (c) { c.setAttribute('role', r === hr ? 'columnheader' : c.tagName === 'TH' ? 'rowheader' : 'cell'); });
        });
        $$('thead, tbody, tfoot', t).forEach(function (g) { g.setAttribute('role', 'rowgroup'); });
      }
    });
  }

  /* ---------- boxes that scroll sideways, and bar labels ----------
     Always scrollable: .fig-body, .sec .eq, .tbl-sc. Rows (.row .wire .pair .grid .lanes .ctl .seg) only become scrollers
     (.is-sc) when, after wrapping, they still do not fit. Every scroller gets data-sc="l|r|lr" (more content on that side),
     which base.css draws as an edge fade, and the ones that really scroll are keyboard-focusable. Canvas content is skipped:
     the canvas pans and zooms itself. */
  function Scrollers() {
    var ROW = '.row, .wire, .pair, .grid, .lanes, .ctl, .seg';
    var els = [], bars = [], ro = window.ResizeObserver ? new ResizeObserver(function () { soon(); }) : null, tick = 0;
    function collect() {  // also called after a recall card is redrawn: its answer may hold a wide .eq
      $$('.fig-body, .sec .eq, .tbl-sc, ' + ROW).forEach(function (n) {
        if (n._sc || n.closest('.canvas')) return;
        n._sc = true; els.push(n);
        n.addEventListener('scroll', function () { one(n); }, { passive: true }); if (ro) ro.observe(n);
      });
      $$('.bars').forEach(function (n) { if (!n._sc && !n.closest('.canvas')) { n._sc = true; bars.push(n); } });
    }
    function one(el) {
      var max = el.scrollWidth - el.clientWidth, sl = Math.round(el.scrollLeft), over = max > 1.5;
      if (el.matches(ROW) && over !== el.classList.contains('is-sc')) el.classList.toggle('is-sc', over);
      var v = over ? (sl > 1 ? 'l' : '') + (max - sl > 1.5 ? 'r' : '') : '';
      if ((el.getAttribute('data-sc') || '') !== v) {
        if (v) el.setAttribute('data-sc', v); else el.removeAttribute('data-sc');
        if (el.classList.contains('tbl-sc')) { if (v) el.parentNode.setAttribute('data-sc', v); else el.parentNode.removeAttribute('data-sc'); }
      }
      if (el.classList.contains('eq') || el.classList.contains('tbl-sc')) {
        if (over && !el.hasAttribute('tabindex')) { el.tabIndex = 0; el.setAttribute('role', 'region'); el.setAttribute('aria-label', el.classList.contains('eq') ? '公式，可左右捲動' : '表格，可左右捲動'); }
        else if (!over && el.hasAttribute('tabindex')) { el.removeAttribute('tabindex'); el.removeAttribute('role'); el.removeAttribute('aria-label'); }
      }
    }
    function long(b) {  // a label that cannot fit on one line in its column: put every label above its bar
      var col = parseFloat(getComputedStyle(b).getPropertyValue('--label')) || 88, hit = false;
      $$('.bar > span', b).forEach(function (s) {
        var css = s.style.cssText;
        s.style.cssText += ';white-space:nowrap;width:max-content;justify-self:start';
        if (s.offsetWidth > col + 1) hit = true;
        s.style.cssText = css;
      });
      if (hit !== b.classList.contains('lbl-top')) b.classList.toggle('lbl-top', hit);
    }
    function run() {
      els = els.filter(function (n) { return n.isConnected; });
      for (var i = els.length - 1; i >= 0; i--) one(els[i]);  // inner boxes first: an outer box must not report what an inner one already scrolls
      bars.forEach(long);
    }
    function soon() { if (!tick) tick = requestAnimationFrame(function () { tick = 0; run(); }); }
    rescan = function () { collect(); soon(); };
    collect();
    $$('.fig').forEach(function (f) { f.addEventListener('fig:change', soon); });
    window.addEventListener('resize', soon);
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(soon);
    window.addEventListener('load', soon);
    run();
  }

  /* ---------- zoomable canvas ----------
     <div class="canvas" aria-label="…">…</div> (optional data-w / data-h = design size in px). The content is moved into
     .cv-stage and scaled with transform: translate() scale(), so SVG and HTML text stay vector-sharp.
     View: fit (everything inside the frame, never above FITMAX x) .. fit x MAXREL; pan is clamped so the content cannot leave.
     A manual zoom or pan is kept across resizes; otherwise every resize (rotation, window, text size, page switch, full
     screen) refits.
     Input (Pointer Events on the frame; the frame cancels the page zoom, so all coordinates are real pixels):
       touch   two fingers: pinch about their midpoint and pan; one finger pans only once zoomed in (touch-action switches from
               "pan-x pan-y", which lets a vertical swipe scroll the page, to "none"); double tap zooms in, again to fit.
               gesturestart/change/end are cancelled so Safari does not also zoom the page; touchmove is cancelled while pinching.
       mouse   drag to pan; Ctrl/Cmd + wheel (and trackpad pinch, which arrives as ctrl+wheel; Safari: gesture events) zooms about
               the cursor; a plain wheel scrolls the page; double click zooms.
       keys    + - zoom, arrows pan, 0 fit (frame focused). Full screen is a modal <dialog> (Esc closes).
     A drag only starts after 6px, so clicks on buttons / data-set nodes inside still work; the click that ends a drag is swallowed. */
  var CV_ICON = {
    in:   '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>',
    out:  '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14"/></svg>',
    fit:  '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 4H5a1 1 0 0 0-1 1v3M16 4h3a1 1 0 0 1 1 1v3M8 20H5a1 1 0 0 1-1-1v-3M16 20h3a1 1 0 0 0 1-1v-3"/><rect x="9" y="9" width="6" height="6" rx="1"/></svg>',
    full: '<svg class="i-out" viewBox="0 0 24 24" aria-hidden="true"><path d="M14 4h6v6M20 4l-7 7M10 20H4v-6M4 20l7-7"/></svg>' +
          '<svg class="i-in" viewBox="0 0 24 24" aria-hidden="true"><path d="M20 10h-6V4M14 10l7-7M4 14h6v6M10 14l-7 7"/></svg>'
  };
  function Canvas(host) {
    var FITMAX = 1.25, FULLMAX = 3, MAXREL = 5, PAD = 8, STEP = 1.4;
    var items = Array.prototype.slice.call(host.childNodes);
    var label = host.getAttribute('aria-label') || host.getAttribute('data-label') || '圖';
    function mk(tag, cls, html) { var n = document.createElement(tag); n.className = cls; if (html) n.innerHTML = html; return n; }
    var box = mk('dialog', 'cv-box'), frame = mk('div', 'cv-frame'), stage = mk('div', 'cv-stage'), bar = mk('div', 'cv-bar');
    box.setAttribute('role', 'presentation');
    frame.tabIndex = 0; frame.setAttribute('role', 'group'); frame.setAttribute('aria-roledescription', '可縮放的圖');
    frame.setAttribute('aria-label', label + '。+ 與 - 縮放，方向鍵平移，0 回到全覽');
    items.forEach(function (n) { stage.appendChild(n); });
    frame.appendChild(stage);
    bar.appendChild(mk('span', 'cv-hint', '<span class="t-mouse">拖曳平移　Ctrl／⌘＋滾輪縮放　雙擊放大</span><span class="t-touch">雙指縮放　拖曳平移　點兩下放大</span>'));
    bar.firstChild.setAttribute('aria-hidden', 'true');
    var NAMES = { in: '放大', out: '縮小', fit: '回到全覽', full: '全螢幕展開' }, btn = {};
    ['in', 'out', 'fit', 'full'].forEach(function (a) {
      var b = mk('button', 'cv-btn', CV_ICON[a]); b.type = 'button'; b.setAttribute('data-a', a); b.setAttribute('aria-label', NAMES[a]);
      btn[a] = b; bar.appendChild(b);
    });
    box.appendChild(frame); box.appendChild(bar); host.appendChild(box); host.classList.add('cv-on');

    var W = 0, H = 0, cw = 0, ch = 0, fit = 1, S = { s: 1, tx: 0, ty: 0 }, manual = false, rq = 0, idle = 0, opener = null, rel = null;
    function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
    function isFull() { return box.classList.contains('cv-full'); }
    function zoomed() { return S.s > fit * 1.02; }
    function bound() {
      var sw = W * S.s, sh = H * S.s;
      S.tx = sw <= cw ? (cw - sw) / 2 : clamp(S.tx, cw - sw, 0);
      S.ty = sh <= ch ? (ch - sh) / 2 : clamp(S.ty, ch - sh, 0);
    }
    function paintBtns() {
      btn.in.setAttribute('aria-disabled', String(S.s >= fit * MAXREL - 0.001));
      btn.out.setAttribute('aria-disabled', String(S.s <= fit * 1.001));
      btn.fit.setAttribute('aria-disabled', String(!manual && S.s <= fit * 1.001));
    }
    function apply(anim) {
      bound();
      if (anim && !(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches)) {
        stage.classList.add('cv-anim'); clearTimeout(apply.t); apply.t = setTimeout(function () { stage.classList.remove('cv-anim'); }, 300);
      } else stage.classList.remove('cv-anim');
      stage.style.transform = 'translate3d(' + S.tx + 'px,' + S.ty + 'px,0) scale(' + S.s + ')';
      frame.classList.toggle('zoomed', zoomed());
      paintBtns();
    }
    function moving() { stage.classList.add('cv-moving'); clearTimeout(idle); idle = setTimeout(function () { stage.classList.remove('cv-moving'); }, 180); }
    function zoomTo(ns, px, py, anim) {  // zoom to scale ns keeping the content under frame point (px, py) where it is
      ns = clamp(ns, fit, fit * MAXREL);
      var k = ns / S.s; S.tx = px - (px - S.tx) * k; S.ty = py - (py - S.ty) * k; S.s = ns;
      manual = ns > fit * 1.001 || manual; apply(anim); moving();
    }
    function reset(anim) { manual = false; S.s = fit; S.tx = (cw - W * fit) / 2; S.ty = (ch - H * fit) / 2; apply(anim); }
    function measure() {
      var dw = parseFloat(host.getAttribute('data-w')), dh = parseFloat(host.getAttribute('data-h'));
      stage.style.width = dw > 0 ? dw + 'px' : ''; stage.style.height = dh > 0 ? dh + 'px' : '';
      var w = Math.max(stage.offsetWidth, stage.scrollWidth), h = Math.max(stage.offsetHeight, stage.scrollHeight);
      if (w > 0 && h > 0) { W = w; H = h; }             // 0 means hidden for the moment: keep the last known size
    }
    function layout() {
      if (!W || !H) return;
      var full = isFull(), nw = frame.clientWidth, nh;
      if (nw < 40) return;                              // hidden (another page of the paged layout): measured again when shown
      if (full) { nh = frame.clientHeight; if (nh < 40) return; }
      else {
        var cap = Math.max(160, Math.min(window.innerHeight * 0.7, 800) - bar.offsetHeight);   // at most 70% of the window
        nh = Math.round(clamp(H * Math.min((nw - PAD * 2) / W, FITMAX) + PAD * 2, 120, cap));
        if (Math.abs(frame.clientHeight - nh) > 0.5) frame.style.height = nh + 'px';
      }
      var nf = Math.min((nw - PAD * 2) / W, (nh - PAD * 2) / H, full ? FULLMAX : FITMAX);
      if (manual && cw && ch) {                         // keep the point at the centre of the frame, and the zoom relative to fit
        var px = (cw / 2 - S.tx) / S.s, py = (ch / 2 - S.ty) / S.s, r = S.s / fit;
        fit = nf; cw = nw; ch = nh; S.s = clamp(r * fit, fit, fit * MAXREL); S.tx = cw / 2 - px * S.s; S.ty = ch / 2 - py * S.s;
        if (S.s <= fit * 1.001) manual = false;
      } else { fit = nf; cw = nw; ch = nh; S.s = fit; S.tx = (cw - W * fit) / 2; S.ty = (ch - H * fit) / 2; }
      apply();
    }
    function soon() {  // next frame; the timer is a fallback for pages whose animation frames are paused (background tab)
      if (rq) return; rq = 1;
      var go = function () { if (!rq) return; rq = 0; measure(); layout(); };
      requestAnimationFrame(go); setTimeout(go, 150);
    }
    if (window.ResizeObserver) { var ro = new ResizeObserver(soon); ro.observe(frame); ro.observe(stage); }
    window.addEventListener('resize', soon);
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(soon);
    measure(); layout();

    /* ----- full screen ----- */
    function enterFull() {
      opener = document.activeElement;
      box.classList.add('cv-full'); box.removeAttribute('role'); box.setAttribute('aria-label', label);
      if (box.showModal) { try { box.showModal(); } catch (e) {} }
      root.classList.add('cv-lock');
      btn.full.setAttribute('aria-label', '離開全螢幕'); manual = false; cw = 0;
      requestAnimationFrame(function () { measure(); layout(); frame.focus({ preventScroll: true }); }); soon();
    }
    function exitFull() {
      if (!isFull()) return;
      box.classList.remove('cv-full'); box.setAttribute('role', 'presentation'); box.removeAttribute('aria-label');
      root.classList.remove('cv-lock'); btn.full.setAttribute('aria-label', NAMES.full); manual = false; cw = 0;
      measure(); layout(); soon();
      try { (opener && document.contains(opener) ? opener : btn.full).focus({ preventScroll: true }); } catch (e) {}
    }
    function toggleFull() { if (isFull()) { if (box.open && box.close) box.close(); else exitFull(); } else enterFull(); }
    box.addEventListener('close', exitFull);
    box.addEventListener('cancel', function () { /* Esc: the dialog closes itself, and 'close' restores the page */ });
    box.addEventListener('keydown', function (e) { if (e.key === 'Escape' && isFull() && !box.open) { e.preventDefault(); exitFull(); } });

    /* ----- buttons and keys ----- */
    bar.addEventListener('click', function (e) {
      var b = e.target.closest ? e.target.closest('.cv-btn') : null;
      if (!b || b.getAttribute('aria-disabled') === 'true' && b.getAttribute('data-a') !== 'full') return;
      var a = b.getAttribute('data-a');
      if (a === 'in') zoomTo(S.s * STEP, cw / 2, ch / 2, true);
      else if (a === 'out') zoomTo(S.s / STEP, cw / 2, ch / 2, true);
      else if (a === 'fit') reset(true);
      else toggleFull();
    });
    frame.addEventListener('keydown', function (e) {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      var k = e.key, step = e.shiftKey ? 160 : 48, used = true;
      if (k === '+' || k === '=') zoomTo(S.s * STEP, cw / 2, ch / 2, true);
      else if (k === '-' || k === '_') zoomTo(S.s / STEP, cw / 2, ch / 2, true);
      else if (k === '0') reset(true);
      else if (e.target === frame && zoomed() && /^Arrow/.test(k)) {
        if (k === 'ArrowLeft') S.tx += step; else if (k === 'ArrowRight') S.tx -= step; else if (k === 'ArrowUp') S.ty += step; else S.ty -= step;
        manual = true; apply(); moving();
      } else used = false;
      if (used) e.preventDefault();
    });
    frame.addEventListener('scroll', function () {  // focus() or find-in-page scrolled the clipped frame: turn it into a pan instead
      if (!frame.scrollLeft && !frame.scrollTop) return;
      S.tx -= frame.scrollLeft; S.ty -= frame.scrollTop; frame.scrollLeft = 0; frame.scrollTop = 0; manual = true; apply();
    });

    /* ----- pointers ----- */
    var ptr = {}, np = 0, pan = null, pinch = null, moved = false, swallow = false, lastTap = null, touchZoomAt = 0;
    function R() { return frame.getBoundingClientRect(); }
    function interactive(t) {
      var n = t && t.closest ? t.closest('button, a[href], input, select, textarea, summary, label, [data-set], [data-toggle], [role="button"]') : null;
      return !!(n && frame.contains(n));
    }
    function toggleZoom(px, py) {
      if (S.s > fit * 1.05) reset(true); else zoomTo(S.s * 2, px, py, true);
    }
    function startPan(p) { pan = { id: p.id, x: p.x, y: p.y, tx: S.tx, ty: S.ty, on: false }; }
    function startPinch() {
      var ids = Object.keys(ptr), a = ptr[ids[0]], b = ptr[ids[1]];
      pinch = { a: ids[0], b: ids[1], d0: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)), s0: S.s, tx0: S.tx, ty0: S.ty, mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2 };
      pan = null; moved = true; moving();
      try { frame.setPointerCapture(a.id); frame.setPointerCapture(b.id); } catch (e) {}
    }
    frame.addEventListener('pointerdown', function (e) {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      if (!np) moved = false;
      var r = R(), p = ptr[e.pointerId] = { id: e.pointerId, x: e.clientX - r.left, y: e.clientY - r.top, x0: e.clientX - r.left, y0: e.clientY - r.top, t: Date.now(), type: e.pointerType, target: e.target };
      np = Object.keys(ptr).length;
      if (np === 2) startPinch(); else if (np === 1 && zoomed()) startPan(p);
    });
    frame.addEventListener('pointermove', function (e) {
      var p = ptr[e.pointerId]; if (!p) return;
      var r = R(); p.x = e.clientX - r.left; p.y = e.clientY - r.top;
      if (Math.hypot(p.x - p.x0, p.y - p.y0) > 10) moved = true;
      if (pinch && ptr[pinch.a] && ptr[pinch.b]) {
        var a = ptr[pinch.a], b = ptr[pinch.b], d = Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)), mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
        var ns = clamp(pinch.s0 * d / pinch.d0, fit, fit * MAXREL), cx = (pinch.mx - pinch.tx0) / pinch.s0, cy = (pinch.my - pinch.ty0) / pinch.s0;
        S.s = ns; S.tx = mx - cx * ns; S.ty = my - cy * ns; manual = true; apply(); moving(); e.preventDefault();
      } else if (pan && pan.id === e.pointerId) {
        var dx = p.x - pan.x, dy = p.y - pan.y;
        if (!pan.on) {
          if (Math.hypot(dx, dy) < 6) return;
          pan.on = true; moved = true; frame.classList.add('dragging');
          try { frame.setPointerCapture(e.pointerId); } catch (x) {}
        }
        S.tx = pan.tx + dx; S.ty = pan.ty + dy; manual = true; apply(); moving(); e.preventDefault();
      }
    });
    function lift(e) {
      var p = ptr[e.pointerId]; if (!p) return;
      delete ptr[e.pointerId]; np = Object.keys(ptr).length;
      if (pinch && (e.pointerId + '' === pinch.a + '' || e.pointerId + '' === pinch.b + '')) {
        pinch = null; swallow = true;
        if (np === 1 && zoomed()) { var q = ptr[Object.keys(ptr)[0]]; startPan(q); }
      }
      if (pan && pan.id === e.pointerId) { if (pan.on) swallow = true; pan = null; }
      frame.classList.remove('dragging');
      if (!np) {
        if (swallow) setTimeout(function () { swallow = false; }, 0);
        if (e.type === 'pointerup' && !moved && p.type !== 'mouse' && Date.now() - p.t < 400 && !interactive(p.target)) {
          var now = Date.now();
          if (lastTap && now - lastTap.t < 380 && Math.hypot(lastTap.x - p.x, lastTap.y - p.y) < 40) { touchZoomAt = now; lastTap = null; toggleZoom(p.x, p.y); }
          else lastTap = { t: now, x: p.x, y: p.y };
        }
      }
    }
    frame.addEventListener('pointerup', lift);
    frame.addEventListener('pointercancel', lift);
    frame.addEventListener('click', function (e) { if (swallow) { e.stopPropagation(); e.preventDefault(); } }, true);
    frame.addEventListener('dblclick', function (e) {
      if (Date.now() - touchZoomAt < 600 || interactive(e.target)) return;
      var r = R(); e.preventDefault(); toggleZoom(e.clientX - r.left, e.clientY - r.top);
    });
    frame.addEventListener('wheel', function (e) {
      if (!(e.ctrlKey || e.metaKey)) return;             // a plain wheel scrolls the page
      e.preventDefault();
      var dy = e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 100 : 1), r = R();
      zoomTo(S.s * Math.exp(-dy * (Math.abs(dy) >= 50 ? 0.0018 : 0.012)), e.clientX - r.left, e.clientY - r.top);
    }, { passive: false });
    // Safari: trackpad pinch on desktop and two-finger pinch on iOS arrive as gesture events and would zoom the page
    var g0 = 1;
    frame.addEventListener('gesturestart', function (e) { e.preventDefault(); g0 = S.s; });
    frame.addEventListener('gesturechange', function (e) {
      e.preventDefault();
      if (pinch) return;                                  // already handled by the pointers
      var r = R(), px = isFinite(e.clientX) && e.clientX ? e.clientX - r.left : cw / 2, py = isFinite(e.clientY) && e.clientY ? e.clientY - r.top : ch / 2;
      zoomTo(g0 * e.scale, px, py);
    });
    frame.addEventListener('gestureend', function (e) { e.preventDefault(); });
    frame.addEventListener('touchmove', function (e) { if (e.touches.length > 1 || zoomed()) e.preventDefault(); }, { passive: false });

    host._cv = {
      fit: function () { reset(); }, zoomIn: function () { zoomTo(S.s * STEP, cw / 2, ch / 2); }, zoomOut: function () { zoomTo(S.s / STEP, cw / 2, ch / 2); },
      fullscreen: toggleFull, refresh: function () { measure(); layout(); },
      state: function () { return { s: S.s, tx: S.tx, ty: S.ty, fit: fit, max: fit * MAXREL, W: W, H: H, cw: cw, ch: ch, manual: manual, full: isFull() }; }
    };
  }

  /* ---------- page chrome ---------- */
  function Chrome() {
    var saved = store.get('theme');
    var dark = saved ? saved === 'dark' : (window.matchMedia && matchMedia('(prefers-color-scheme: dark)').matches);
    if (dark) root.dataset.theme = 'dark';
    var tb = $('.theme-btn');
    if (tb) tb.addEventListener('click', function () {
      var d = root.dataset.theme === 'dark';
      if (d) delete root.dataset.theme; else root.dataset.theme = 'dark';
      store.set('theme', d ? 'light' : 'dark');
    });
    var bar = $('.read-bar');
    function onScroll() {
      var h = document.documentElement.scrollHeight - window.innerHeight;
      var p = pager && pager.active() ? pager.progress() : (h > 0 ? Math.min(1, window.scrollY / h) : 0);
      if (bar) bar.style.setProperty('--read', p);
    }
    paint = onScroll;
    window.addEventListener('scroll', onScroll, { passive: true }); onScroll();
    document.addEventListener('click', function (e) {  // wide layout: an in-page link to something far away jumps instead of a seconds-long smooth scroll
      if (e.defaultPrevented || e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || (pager && pager.active())) return;
      var a = e.target.closest && e.target.closest('a[href^="#"]'); if (!a) return;
      var id = a.getAttribute('href').slice(1); try { id = decodeURIComponent(id); } catch (x) {}
      var t = id && document.getElementById(id);
      if (!t || Math.abs(t.getBoundingClientRect().top) <= 2 * window.innerHeight) return;
      e.preventDefault(); reveal(t);
      try { history.replaceState(history.state, '', '#' + id); } catch (x) {}
    });
    var links = $$('.toc a');
    if (links.length && 'IntersectionObserver' in window) {
      var io = new IntersectionObserver(function (es) {
        es.forEach(function (e) {
          if (!e.isIntersecting) return;
          links.forEach(function (a) { a.classList.toggle('here', a.getAttribute('href') === '#' + e.target.id); });
        });
      }, { rootMargin: '-10% 0px -70% 0px' });
      $$('.sec[id]').forEach(function (s) { io.observe(s); });
    }
  }

  /* ---------- phone layout: one section per page ----------
     Active while matchMedia(MQ) matches (html.paged). Pages are the top-level .sec elements; the .head rides on the first
     page and the .foot on the last. A page is "shown" by .pg-cur on its elements (CSS hides the rest), so nothing is removed
     or rebuilt and figure state, card progress and scroll-independent state survive a switch to the wide layout and back.
     Creates (all outside .page, so wide screens and render_cards.py never see them): .pg-bar, .pg-sheet; and one .pg-next
     button that is moved into the current .sec. Keys: xp:<doc>:pos = reading position, xp:pref:fs = text size. */
  function Pager() {
    var mq = window.matchMedia && window.matchMedia(MQ), main = $('main.page');
    var secs = main ? $$('.sec', main).filter(function (s) { return s.parentNode === main; }) : [];
    if (!mq || !secs.length) return;
    var last = secs.length - 1;
    var kids = $$('.head, .foot', main).filter(function (n) { return n.parentNode === main; });
    var head = kids.filter(function (n) { return n.classList.contains('head'); })[0];
    var foot = kids.filter(function (n) { return n.classList.contains('foot'); })[0];
    var on = false, cur = 0, want = null, moved = false, timer = null, wideI = 0, resizedAt = 0;
    var pages = secs.map(function (s, i) {
      return { id: s.id || '', title: s.id === 'review' ? '總複習' : (s.dataset.title || '第 ' + (i + 1) + ' 段') };
    });

    /* ----- elements ----- */
    function mk(tag, cls, html) {
      var n = document.createElement(tag); if (cls) n.className = cls; if (html) n.innerHTML = html;
      if (tag === 'button') n.type = 'button';
      return n;
    }
    var bar = mk('nav', 'pg-bar'), bPrev = mk('button', 'pg-prev', '<span aria-hidden="true">‹</span>'),
        bMid = mk('button', 'pg-mid', '<span class="pg-no"></span><span class="pg-sep"> · </span><span class="pg-ttl"></span>'),
        bFs = mk('button', 'pg-fs', '<b>Aa</b><small></small>'),
        bNext = mk('button', 'pg-nextb', '<span aria-hidden="true">›</span>');
    bar.setAttribute('aria-label', '段落導覽');
    bPrev.setAttribute('aria-label', '上一段'); bNext.setAttribute('aria-label', '下一段');
    bMid.setAttribute('aria-haspopup', 'dialog'); bMid.setAttribute('aria-expanded', 'false');
    [bPrev, bMid, bFs, bNext].forEach(function (b) { bar.appendChild(b); });
    var noEl = $('.pg-no', bMid), ttlEl = $('.pg-ttl', bMid), lvEl = $('small', bFs);

    var sheet = mk('div', 'pg-sheet', '<div class="pg-scrim"></div><div class="pg-panel"><div class="pg-ph"><b>目錄</b></div><div class="pg-list"></div></div>');
    sheet.setAttribute('role', 'dialog'); sheet.setAttribute('aria-modal', 'true'); sheet.setAttribute('aria-label', '目錄');
    var panel = $('.pg-panel', sheet), list = $('.pg-list', sheet), bClose = mk('button', 'pg-x', '關閉');
    $('.pg-ph', sheet).appendChild(bClose);
    pages.forEach(function (p, i) {
      var a = mk('a', '', '<span class="pg-n"></span><span class="pg-t"></span>');
      a.href = '#' + p.id; a.setAttribute('data-i', i);
      $('.pg-n', a).textContent = p.id === 'review' ? '' : (i < 9 ? '0' : '') + (i + 1);
      $('.pg-t', a).textContent = p.title;
      list.appendChild(a);
    });
    var nextBtn = mk('button', 'pg-next');
    document.body.appendChild(bar); document.body.appendChild(sheet);

    /* ----- helpers ----- */
    function byId(id) { try { id = decodeURIComponent(id); } catch (e) {} return id ? document.getElementById(id) : null; }
    function pageOf(t) {  // which page an element lives on, -1 if none
      var n = t; while (n && n.parentNode !== main) n = n.parentNode;
      if (!n) return -1;
      var i = secs.indexOf(n);
      return i >= 0 ? i : n === head ? 0 : n === foot ? last : -1;
    }
    function indexOfId(id) { for (var i = 0; i < pages.length; i++) if (pages[i].id && pages[i].id === id) return i; return -1; }
    function sync() {  // the hash names the current section; replaceState, so no history entries
      var id = pages[cur].id;
      if (!id || location.hash === '#' + id) return;
      try { history.replaceState(history.state, '', '#' + id); } catch (e) {}
    }
    function savePos() {  // not while a restore is still pending and the reader has not touched anything: it would save the unscrolled page
      if (on && !(want && !moved)) store.set('pos', { s: pages[cur].id, y: Math.round(window.scrollY) });
    }
    function progress() {  // whole-article progress: pages done plus how far down this page
      var h = root.scrollHeight - window.innerHeight;
      return (cur + (h > 0 ? Math.min(1, Math.max(0, window.scrollY / h)) : 1)) / pages.length;
    }

    /* ----- paging ----- */
    function show(i, o) {
      o = o || {};
      i = Math.max(0, Math.min(last, i)); cur = i;
      if (!o.enter) want = null;
      secs.forEach(function (s, k) { s.classList.toggle('pg-cur', k === i); });
      if (head) head.classList.toggle('pg-cur', i === 0);
      if (foot) foot.classList.toggle('pg-cur', i === last);
      if (i < last) { nextBtn.textContent = '下一段：' + pages[i + 1].title; secs[i].appendChild(nextBtn); }
      else if (nextBtn.parentNode) nextBtn.parentNode.removeChild(nextBtn);
      noEl.textContent = (i + 1) + ' / ' + pages.length; ttlEl.textContent = pages[i].title;
      bMid.setAttribute('aria-label', '開啟目錄，目前第 ' + (i + 1) + ' 段，共 ' + pages.length + ' 段');
      bPrev.disabled = i === 0; bNext.disabled = i === last;
      $$('a', list).forEach(function (a, k) { if (k === i) a.setAttribute('aria-current', 'true'); else a.removeAttribute('aria-current'); });
      sync();
      if (o.top !== false) jumpTo(0);
      savePos(); if (paint) paint();
    }
    function ensure(t) { if (!on) return; var i = pageOf(t); if (i >= 0 && i !== cur) show(i, { top: false }); }

    /* ----- text size (state and logic are shared with the wide layout's .fs-btn: see cycleFs) ----- */
    function paintFs() {
      lvEl.textContent = LVNAME[fs];
      bFs.setAttribute('aria-label', '字級：' + LVNAME[fs] + '，點一下切換');
    }
    fsViews.push(paintFs); paintFs();
    bFs.addEventListener('click', cycleFs);

    /* ----- contents sheet ----- */
    function openSheet() {
      if (sheet.classList.contains('open')) return;
      sheet.classList.add('open'); root.classList.add('pg-lock');
      main.setAttribute('inert', ''); bar.setAttribute('inert', ''); bMid.setAttribute('aria-expanded', 'true');
      var here = $('a[aria-current="true"]', list);
      list.scrollTop = here ? Math.max(0, here.offsetTop - (list.clientHeight - here.offsetHeight) / 2) : 0;
      (here || bClose).focus({ preventScroll: true });
    }
    function closeSheet(keepFocus) {
      if (!sheet.classList.contains('open')) return;
      sheet.classList.remove('open'); root.classList.remove('pg-lock');
      main.removeAttribute('inert'); bar.removeAttribute('inert'); bMid.setAttribute('aria-expanded', 'false');
      if (!keepFocus) bMid.focus({ preventScroll: true });
    }
    bMid.addEventListener('click', openSheet);
    bClose.addEventListener('click', function () { closeSheet(); });
    $('.pg-scrim', sheet).addEventListener('click', function () { closeSheet(); });
    list.addEventListener('click', function (e) {
      var a = e.target.closest('a'); if (!a) return;
      e.preventDefault(); closeSheet(); show(Number(a.getAttribute('data-i')));
    });

    /* ----- on / off ----- */
    function enter(first) {
      var i = 0, y = 0, tgt = null;
      if (first) {  // from the URL hash, else from the saved reading position
        var t = byId(location.hash.slice(1)), saved = store.get('pos'), pi = t ? pageOf(t) : -1, k;
        if (pi >= 0) { i = pi; if (t !== secs[pi]) tgt = t; else if (saved && saved.s === pages[pi].id) y = Number(saved.y) || 0; }
        else if (saved && saved.s && (k = indexOfId(saved.s)) >= 0) { i = k; y = Number(saved.y) || 0; }
      } else i = wideI;  // the section the wide layout was showing (see the scroll handler)
      on = true; want = { y: y, tgt: tgt }; root.classList.add('paged'); relayout();
      try { history.scrollRestoration = 'manual'; } catch (e) {}
      show(i, { top: false, enter: true });
      if (tgt) reveal(tgt); else jumpTo(y);
    }
    function leave() {
      closeSheet(true);
      var i = cur; on = false; want = null; wideI = cur;
      root.classList.remove('paged'); relayout();
      secs.forEach(function (s) { s.classList.remove('pg-cur'); });
      if (head) head.classList.remove('pg-cur');
      if (foot) foot.classList.remove('pg-cur');
      if (nextBtn.parentNode) nextBtn.parentNode.removeChild(nextBtn);
      try { history.scrollRestoration = 'auto'; } catch (e) {}
      jumpTo(i === 0 ? 0 : Math.max(0, secs[i].getBoundingClientRect().top + window.scrollY - 24));
      if (paint) paint();
    }
    function onMq() { if (mq.matches && !on) enter(false); else if (!mq.matches && on) leave(); }
    if (mq.addEventListener) mq.addEventListener('change', onMq); else if (mq.addListener) mq.addListener(onMq);

    /* ----- input ----- */
    bPrev.addEventListener('click', function () { show(cur - 1); });
    bNext.addEventListener('click', function () { show(cur + 1); });
    nextBtn.addEventListener('click', function () { show(cur + 1); });
    document.addEventListener('click', function (e) {  // any in-page link may point at another page
      if (!on || e.defaultPrevented || e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      var a = e.target.closest && e.target.closest('a[href^="#"]');
      var t = a && byId(a.getAttribute('href').slice(1));
      if (t) { e.preventDefault(); reveal(t); }
    });
    window.addEventListener('hashchange', function () {  // typed into the address bar, or set by the host app
      var t = on && byId(location.hash.slice(1)), i = t ? pageOf(t) : -1;
      if (i < 0) return;
      if (t === secs[i]) show(i); else reveal(t);
    });
    document.addEventListener('keydown', function (e) {
      if (!on || e.defaultPrevented) return;
      if (sheet.classList.contains('open')) {
        if (e.key === 'Escape') closeSheet();
        else if (e.key === 'Tab') {
          var f = $$('button, a[href]', panel), a = document.activeElement;
          if (e.shiftKey && a === f[0]) { e.preventDefault(); f[f.length - 1].focus(); }
          else if (!e.shiftKey && a === f[f.length - 1]) { e.preventDefault(); f[0].focus(); }
        }
        return;
      }
      if ((e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
      if (e.target.closest && e.target.closest('input, select, textarea, [contenteditable], [role="slider"], .step-nav, .cv-box, .chal')) return;
      show(cur + (e.key === 'ArrowRight' ? 1 : -1));
    });

    /* ----- reading position: throttled save, and one re-apply after load (fonts and MathML settle) ----- */
    window.addEventListener('scroll', function () {
      if (!on) {  // wide layout: remember which section is at the top, so a later switch to phone knows where the reader was
        if (Date.now() - resizedAt < 300) return;  // scrolls caused by the resize itself (reflow, scroll anchoring) say nothing about the reader
        secs.forEach(function (s, k) { if (s.getBoundingClientRect().top <= 120) wideI = k; });
        return;
      }
      if (timer) return;
      timer = setTimeout(function () { timer = null; savePos(); }, 400);
    }, { passive: true });
    window.addEventListener('resize', function () { resizedAt = Date.now(); });
    if (!mq.matches) secs.forEach(function (s, k) { if (s.getBoundingClientRect().top <= 120) wideI = k; });
    window.addEventListener('pagehide', savePos);
    document.addEventListener('visibilitychange', function () { if (document.hidden) savePos(); });
    ['pointerdown', 'wheel', 'keydown', 'touchstart'].forEach(function (n) {
      window.addEventListener(n, function () { moved = true; }, { passive: true, capture: true });
    });
    function settle() {
      if (!on || moved || !want) return;
      if (want.tgt) want.tgt.scrollIntoView({ block: 'start' }); else jumpTo(want.y);
    }
    function settleSoon() { settle(); setTimeout(settle, 300); }
    if (document.readyState === 'complete') setTimeout(settleSoon, 0); else window.addEventListener('load', settleSoon);

    pager = { active: function () { return on; }, ensure: ensure, progress: progress, barHeight: function () { return bar.offsetHeight; } };
    if (mq.matches) enter(true);
    refreshReview();  // paint the answer-status dots onto the new contents sheet
  }

  /* ---------- challenges: goal, predict, match, order ----------
     Four small games an author can drop into an article, all declared in HTML (see references/components.md):
       .goal     inside a .fig: reach a state (data-goal, an expression over the figure's state); optional data-solve, data-hold
       .predict  pick a guess before something is revealed (data-reveal="<id>" marks what it hides)
       .match    drag items onto slots (.chip data-key, .slot data-accept)
       ol.order  put the <li data-pos> items in order
     Every challenge has a stable data-id. Records live in xp:<doc>:ch as { id: { d: when the reader reached it, s: when the
     solution was viewed, c / r: a prediction's choice and whether it was right } }. "Done" (d) wins over "solved" (s).
     Public: explorable.challenges(), .challenge(id), .resetChallenges(), and the
     document event "challenge:change" ({ id, type, section, status, previous }). */
  var chRec = store.get('ch'); if (!chRec || typeof chRec !== 'object') chRec = {};
  var chList = [], chById = {}, chSecs = [], chUid = 0;
  function reduced() { return !!(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches); }
  function buzz(ms) { try { if (!reduced() && navigator.vibrate) navigator.vibrate(ms); } catch (e) {} }  // iOS Safari has no vibrate: that is fine
  function node(tag, cls, html) {
    var n = document.createElement(tag); if (cls) n.className = cls; if (html != null) n.innerHTML = html;
    if (tag === 'button') n.type = 'button';
    return n;
  }
  function nid(p) { return 'ch-' + p + (++chUid); }
  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
  function textOf(n) { return n ? n.textContent.replace(/\s+/g, ' ').trim() : ''; }
  function chStatus(id) { var r = chRec[id]; return r && r.d ? 'done' : r && r.s ? 'solved' : 'todo'; }
  function chSave() { store.set('ch', chRec); }
  function chMark(c, how, extra) {
    var before = chStatus(c.id), r = chRec[c.id] || (chRec[c.id] = {});
    if (!r[how]) r[how] = Date.now();
    r.v = how;   // what the reader last saw: d = reached it, s = looked at the solution, p = playing again (see chReplay)
    if (extra) for (var k in extra) r[k] = extra[k];
    chSave(); chNotify(c, before);
  }
  function chReplay(c) {  // 再玩一次 / 重新猜: the record (and the progress squares) stay, but a reload must come back to the game, not the answer
    var r = chRec[c.id]; if (!r || r.v === 'p') return;
    r.v = 'p'; chSave();
  }
  function chView(id) {  // the view to restore on load: 'd', 's' or '' (play)
    var r = chRec[id]; if (!r) return '';
    var v = r.v || (r.d ? 'd' : r.s ? 's' : '');
    return v === 'p' ? '' : v;
  }
  function chNotify(c, before) {
    chPaint();
    var now = chStatus(c.id);
    if (now !== before) document.dispatchEvent(new CustomEvent('challenge:change', { detail: { id: c.id, type: c.type, section: c.secId, status: now, previous: before } }));
  }
  function sayer(host) {  // an aria-live region: clear, then set, so the same sentence can be announced twice
    var n = node('div', 'chal-live'); n.setAttribute('role', 'status'); n.setAttribute('aria-live', 'polite'); host.appendChild(n);
    var t = 0;
    return function (text) { n.textContent = ''; clearTimeout(t); t = setTimeout(function () { n.textContent = text; }, 40); };
  }
  function chrome(box, c) {  // the header every challenge shares: tag ("挑戰 2 / 3") and status
    box.classList.add('chal', 'chal-' + c.type);
    var head = node('div', 'chal-head', '<span class="chal-tag"></span><span class="chal-st"><i class="chal-ck" aria-hidden="true"></i><span></span></span>');
    box.insertBefore(head, box.firstChild);
    c.box = box; c.tag = $('.chal-tag', head); c.stEl = $('.chal-st span', head); c.say = sayer(box);
  }
  function actions(box, c, spec) {
    var wrap = node('div', 'chal-actions'); c.btn = {};
    spec.forEach(function (s) { var b = node('button', 'btn' + (s[2] ? ' ' + s[2] : ''), s[1]); b.setAttribute('data-act', s[0]); c.btn[s[0]] = b; wrap.appendChild(b); });
    box.appendChild(wrap); return wrap;
  }
  function msgBox(box, after) {  // the visible feedback line. It is a live region itself, so do not also send the same words to c.say
    var m = node('div', 'chal-msg'); m.setAttribute('role', 'status'); m.setAttribute('aria-live', 'polite');
    if (after && after.parentNode === box) box.insertBefore(m, after.nextSibling); else box.appendChild(m);
    var f = function (what, kind) {
      m.className = 'chal-msg' + (kind ? ' ' + kind : ''); m.textContent = '';
      if (typeof what === 'string') m.textContent = what; else if (what) m.appendChild(what);
      f.kind = what ? (kind || 'info') : '';
    };
    f.kind = ''; return f;
  }
  function Hints(scope) {  // .hint paragraphs appear one at a time
    var list = $$('.hint', scope), h = { list: list, k: 0, total: list.length };
    list.forEach(function (n, i) { n.classList.add('hint-off'); n.insertAdjacentHTML('afterbegin', '<span class="hint-n">提示 ' + (i + 1) + '</span>'); });
    h.next = function () {  // returns the hint's own text, for the screen reader (without the "提示 N" label: a hint may start with a number)
      if (h.k >= h.total) return ''; var n = list[h.k++]; n.classList.remove('hint-off');
      var c = n.cloneNode(true), lab = $('.hint-n', c); if (lab) lab.parentNode.removeChild(lab); return textOf(c);
    };
    h.reset = function () { h.k = 0; list.forEach(function (n) { n.classList.add('hint-off'); }); };
    h.all = function () { list.forEach(function (n) { n.classList.remove('hint-off'); }); h.k = h.total; };
    return h;
  }
  function chUnlock() {  // a goal opens once every earlier goal in the same figure has a record; returns the first that just opened
    var woke = null;
    chList.forEach(function (c) {
      if (c.type !== 'goal') return;
      var lock = c.prev.some(function (p) { return chStatus(p.id) === 'todo'; });
      if (c.locked && !lock && !woke) woke = c;
      if (c.locked !== lock) { c.locked = lock; c.box.classList.toggle('is-locked', lock); if (!lock && c.check) c.check(); }
    });
    return woke;
  }

  /* ----- dragging (Pointer Events), shared by match and order -----
     Mouse: drag after 4px. Touch / pen: a long press (200ms) picks the item up, or a mostly horizontal move of 10px does at
     once (items are touch-action: pan-y, so a vertical swipe stays a page scroll). Once picked up, touchmove is cancelled so
     the page does not scroll, and the page auto-scrolls when the finger nears the top or the bottom edge. The item itself
     moves with a transform (no clone), measured against the real rect, so it does not matter how the page is zoomed. */
  var dragLock = null;
  document.addEventListener('touchmove', function (e) { if (dragLock && dragLock.lock && e.cancelable) e.preventDefault(); }, { passive: false });
  function Dragger(host, cfg) {
    var d = null, swallow = false, raf = 0;
    function scaleOf(n) {  // screen px per local px, measured: engines disagree about rects inside a zoomed box
      var t = n.style.transform, a = n.getBoundingClientRect();
      n.style.transform = 'translate(100px,0)'; var b = n.getBoundingClientRect(); n.style.transform = t;
      var k = (b.left - a.left) / 100; return k > 0.05 ? k : 1;
    }
    function begin() {
      d.on = true; d.lock = true; dragLock = d; d.sy = window.scrollY;
      var it = d.it, r = it.getBoundingClientRect(), h = host.getBoundingClientRect();
      d.f = scaleOf(it);
      d.minX = h.left - r.left; d.maxX = h.right - r.right; d.minY = h.top - r.top; d.maxY = h.bottom - r.bottom;   // keep the item inside its challenge
      if (d.minX > d.maxX) { d.minX = -1e5; d.maxX = 1e5; }
      if (d.minY > d.maxY) { d.minY = -1e5; d.maxY = 1e5; }
      it.classList.remove('armed'); it.classList.add('dragging'); it.style.pointerEvents = 'none'; host.classList.add('is-dragging');
      try { it.setPointerCapture(d.id); } catch (e) {}
      if (cfg.start) cfg.start(it);
      loop();
    }
    function move() {
      var tx = clamp(d.x - d.x0, d.minX, d.maxX), ty = clamp(d.y - d.y0 + (window.scrollY - d.sy), d.minY, d.maxY);
      d.it.style.transform = 'translate(' + (tx / d.f) + 'px,' + (ty / d.f) + 'px)';
      cfg.over(d.it, document.elementFromPoint(d.x, d.y));
    }
    function loop() {
      if (!d || !d.on) return;
      var edge = 70, bot = window.innerHeight - (pager && pager.active() ? pager.barHeight() : 0) - edge, v = 0;
      if (d.y < edge) v = -Math.min(18, 2 + (edge - d.y) / edge * 16); else if (d.y > bot) v = Math.min(18, 2 + (d.y - bot) / edge * 16);
      if (v) { jumpTo(Math.max(0, window.scrollY + v)); move(); }
      raf = requestAnimationFrame(loop);
    }
    function end(drop) {
      if (!d) return;
      var x = d; d = null; dragLock = null; clearTimeout(x.timer); cancelAnimationFrame(raf);
      x.it.classList.remove('armed');
      if (!x.on) return;                                 // it never became a drag: the click goes through
      host.classList.remove('is-dragging'); x.it.classList.remove('dragging');
      var hit = drop ? document.elementFromPoint(x.x, x.y) : null, ok = false;   // the item is still pointer-events: none here
      x.it.style.pointerEvents = '';
      if (drop) ok = !!cfg.drop(x.it, hit); else if (cfg.cancel) cfg.cancel(x.it);
      if (ok) x.it.style.transform = '';
      else { x.it.classList.add('snap'); x.it.style.transform = ''; setTimeout(function () { x.it.classList.remove('snap'); }, 300); }
      cfg.over(null, null);
      swallow = true; setTimeout(function () { swallow = false; }, 0);   // the click that ends a drag is not a tap
    }
    host.addEventListener('pointerdown', function (e) {
      if (d || !e.isPrimary || (e.pointerType === 'mouse' && e.button !== 0)) return;
      var it = cfg.pick(e.target); if (!it) return;
      var touch = e.pointerType !== 'mouse';
      d = { it: it, id: e.pointerId, x0: e.clientX, y0: e.clientY, x: e.clientX, y: e.clientY, touch: touch, armed: !touch, on: false, lock: false, timer: 0 };
      if (touch) d.timer = setTimeout(function () {
        if (!d || d.on) return;
        d.armed = true; d.lock = true; dragLock = d; it.classList.add('armed'); buzz(8);
      }, 200);
    });
    host.addEventListener('pointermove', function (e) {
      if (!d || e.pointerId !== d.id) return;
      d.x = e.clientX; d.y = e.clientY;
      var dx = d.x - d.x0, dy = d.y - d.y0, dist = Math.sqrt(dx * dx + dy * dy);
      if (!d.on) {
        if (!d.touch) { if (dist > 4) begin(); }
        else if (d.armed) { if (dist > 2) begin(); }
        else if (dist > 10) { if (Math.abs(dx) > Math.abs(dy) * 1.2) begin(); else { clearTimeout(d.timer); d = null; } }   // vertical: a page scroll, not ours
        if (!d || !d.on) return;
      }
      if (e.cancelable) e.preventDefault();
      move();
    });
    host.addEventListener('pointerup', function (e) { if (d && e.pointerId === d.id) { d.x = e.clientX; d.y = e.clientY; end(true); } });
    host.addEventListener('pointercancel', function (e) { if (d && e.pointerId === d.id) end(false); });
    host.addEventListener('click', function (e) { if (swallow) { e.stopPropagation(); e.preventDefault(); } }, true);
    host.addEventListener('contextmenu', function (e) { if (cfg.pick(e.target)) e.preventDefault(); });  // Android shows a menu on long press
    document.addEventListener('keydown', function (e) { if (d && d.on && e.key === 'Escape') end(false); });
  }

  /* ----- 1. goal: reach a state of the figure ----- */
  function Goal(el, c) {
    var figEl = el.closest('.fig'), expr = (el.dataset.goal || '').trim();
    var hold = el.dataset.hold === undefined ? 600 : Math.max(0, parseFloat(el.dataset.hold) || 0);
    var solve = el.dataset.solve ? parsePairs(el.dataset.solve) : null;
    var q = $('.goal-q', el), win = $('.goal-win', el), view = 'play', armed = false, timer = 0;
    if (q) { q.id = q.id || nid('q'); el.setAttribute('role', 'group'); el.setAttribute('aria-labelledby', q.id); }
    if (win) win.classList.add('chal-win');
    c.title = textOf(q) || c.id;
    chrome(el, c);
    var note = node('p', 'goal-note', '目前的狀態已經符合了。先把它移開，再自己調回來，才算重新達成。');
    if (q) q.parentNode.insertBefore(note, q.nextSibling); else el.appendChild(note);
    var hint = Hints(el);
    if (!solve && win && figEl) {  // without data-solve, 看解答 cannot move the figure: say so, or the answer text describes a figure the reader does not see
      win.insertBefore(node('p', 'goal-nosolve', '看解答不會替你操作上面的圖；' + (hint.total ? '照提示' : '照下面的說明') + '自己操作一次，就能在圖上看到這個結果。'), win.firstChild);
    }
    actions(el, c, [['hint', '給我提示'], ['solve', '看解答', 'quiet'], ['again', '再玩一次', 'quiet']]);
    function fig() { return figEl && figEl._fig; }
    function ok() { var f = fig(); return !!(f && expr && test(expr, f.state)); }
    function holding(on) { el.classList.toggle('holding', on); if (on) el.style.setProperty('--hold', hold + 'ms'); }
    function stop() { if (timer) { clearTimeout(timer); timer = 0; } holding(false); }
    function render() {
      el.classList.toggle('is-play', view === 'play'); el.classList.toggle('is-done', view === 'won'); el.classList.toggle('is-peek', view === 'peek');
      c.stEl.textContent = view === 'won' ? '已達成' : view === 'peek' ? '看了解答' : '進行中';
      var more = hint.k < hint.total;
      c.btn.hint.hidden = view !== 'play' || !more;
      c.btn.hint.textContent = '給我提示' + (hint.total ? '（' + hint.k + ' / ' + hint.total + '）' : '');
      c.btn.solve.hidden = view !== 'play' || more;
      c.btn.again.hidden = view === 'play';
      note.hidden = !(view === 'play' && expr && !armed && !c.locked && ok());
      c.view = view;
    }
    function check() {
      if (view !== 'play' || c.locked || !expr) { render(); return; }
      if (!ok()) { armed = true; stop(); render(); return; }
      render();
      if (!armed) return;                    // already true when the game (re)started: the reader has to leave and come back
      if (hold <= 0) { won(); return; }
      if (!timer) {                          // it has to stay true for `hold` ms: a slider passing through does not count
        holding(true);
        timer = setTimeout(function () { timer = 0; holding(false); if (view === 'play' && ok()) won(); }, hold);
      }
    }
    function won() {
      if (view !== 'play') return false;
      view = 'won'; stop(); render();
      el.classList.add('just'); setTimeout(function () { el.classList.remove('just'); }, 1400);
      buzz(18);
      chMark(c, 'd');
      var nx = chUnlock();
      c.say('達成了。說明顯示在下面。' + (nx ? '下一關已經解鎖。' : ''));
      return true;
    }
    function peek() {
      if (view !== 'play') return false;
      view = 'peek'; stop();
      if (solve && fig()) fig().set(solve);   // view is no longer 'play', so this cannot count as reaching the goal
      hint.all(); render();
      chMark(c, 's');
      var nx = chUnlock();
      c.say('這是解答，說明顯示在下面。' + (nx ? '下一關已經解鎖。' : ''));
      return true;
    }
    function again(quiet) {
      chReplay(c);
      view = 'play'; hint.reset(); armed = false; stop(); render(); check();
      if (!quiet) c.say('已重置。圖還是原來的樣子，可以再試一次。');
    }
    el.addEventListener('click', function (e) {
      var b = e.target.closest ? e.target.closest('[data-act]') : null; if (!b || !el.contains(b)) return;
      var a = b.getAttribute('data-act');
      if (a === 'hint') { var t = hint.next(); render(); if (t) c.say('提示 ' + hint.k + '：' + t); }
      else if (a === 'solve') peek();
      else if (a === 'again') again();
    });
    if (figEl) figEl.addEventListener('fig:change', check);
    var v0 = chView(c.id); if (v0 === 'd') view = 'won'; else if (v0 === 's') { view = 'peek'; hint.all(); }
    c.check = check; c.achieve = won; c.solve = peek; c.reset = function () { again(); };
    c.jump = function () { return figEl || el; };
    render();
  }

  /* ----- 2. predict: guess first, then see ----- */
  function Predict(el, c) {
    var opts = $$('[data-opt]', el), afters = $$('.predict-after', el), q = $('.predict-q', el);
    var answer = el.dataset.answer || '', vname = el.dataset.var || 'predicted', rname = el.dataset.var ? vname + 'Right' : 'predictRight';
    var targets = $$('[data-reveal]').filter(function (t) { return t.getAttribute('data-reveal') === c.id; });
    var figEl = el.closest('.fig') || (targets[0] && (targets[0].matches('.fig') ? targets[0] : targets[0].closest('.fig') || $('.fig', targets[0]))) || null;
    var chosen = null;
    c.title = textOf(q) || c.id; chrome(el, c);
    if (q) q.id = q.id || nid('q');
    var box = node('div', 'predict-opts'); box.setAttribute('role', 'group'); if (q) box.setAttribute('aria-labelledby', q.id);
    if (opts[0]) opts[0].parentNode.insertBefore(box, opts[0]);
    opts.forEach(function (b) { b._html = b.innerHTML; b.type = 'button'; b.setAttribute('aria-pressed', 'false'); b.innerHTML = '<span class="pd-t">' + b._html + '</span>'; box.appendChild(b); });
    var res = node('div', 'predict-result'); res.setAttribute('role', 'status'); res.setAttribute('aria-live', 'polite');
    box.parentNode.insertBefore(res, box.nextSibling);
    var dd = null;   // "the rest appears once you choose": only true before a choice, so it goes away after one
    if (targets.length) { dd = node('p', 'chal-live', '選好之後，後面被遮住的內容才會出現。'); dd.id = nid('d'); el.appendChild(dd); }
    var canInert = 'inert' in HTMLElement.prototype;
    function lock(on) {  // hidden from the eye (blur), from the keyboard and from assistive technology (inert + aria-hidden)
      targets.forEach(function (t) {
        if (on) {
          t.classList.add('pd-locked'); t.setAttribute('aria-hidden', 'true');
          if (canInert) t.inert = true;
          else $$('a[href], button, input, select, textarea, summary, [tabindex]', t).forEach(function (f) { f.setAttribute('data-pd-ti', f.hasAttribute('tabindex') ? f.getAttribute('tabindex') : ''); f.tabIndex = -1; });
          if (!t._veil) { t._veil = node('div', 'pd-veil', '<span>先猜猜看</span>'); t._veil.setAttribute('aria-hidden', 'true'); t.appendChild(t._veil); }
        } else {
          t.classList.remove('pd-locked'); t.removeAttribute('aria-hidden');
          if (canInert) t.inert = false;
          else $$('[data-pd-ti]', t).forEach(function (f) { var v = f.getAttribute('data-pd-ti'); if (v === '') f.removeAttribute('tabindex'); else f.setAttribute('tabindex', v); f.removeAttribute('data-pd-ti'); });
          if (t._veil && t._veil.parentNode) t._veil.parentNode.removeChild(t._veil); t._veil = null;
        }
      });
    }
    function put(key) {  // the choice goes into the figure's state: predicted=<key>, predictRight=true|false ('' when there is no right answer)
      var f = figEl && figEl._fig; if (!f) return;
      var p = {}; p[vname] = key || ''; p[rname] = key && answer ? key === answer : ''; f.set(p);
    }
    function optOf(k) { return opts.filter(function (b) { return b.getAttribute('data-opt') === k; })[0]; }
    function render(first) {
      var bAns = optOf(answer);
      opts.forEach(function (b) {
        var k = b.getAttribute('data-opt'), mine = chosen === k, right = !!chosen && !!answer && k === answer;
        b.classList.toggle('is-chosen', mine); b.classList.toggle('is-right', right);
        b.setAttribute('aria-pressed', String(mine)); b.setAttribute('aria-disabled', String(!!chosen));
        var t = $('.pd-tag', b); if (t) t.parentNode.removeChild(t);
        if (chosen && (mine || right)) b.appendChild(node('span', 'pd-tag', mine && right ? '你的預測．正確' : mine ? '你的預測' : '正確答案'));
      });
      c.view = chosen ? 'won' : 'play'; c.stEl.textContent = chosen ? '已作答' : '先猜猜看';
      el.classList.toggle('is-done', !!chosen); el.classList.toggle('is-play', !chosen);
      if (dd) { dd.hidden = !!chosen; if (chosen) box.removeAttribute('aria-describedby'); else box.setAttribute('aria-describedby', dd.id); }
      if (!chosen) { res.innerHTML = ''; res.className = 'predict-result'; return; }
      var after = afters.filter(function (a) { return a.getAttribute('data-for') === chosen; })[0] || afters.filter(function (a) { return !a.hasAttribute('data-for'); })[0];
      var right = answer && chosen === answer;
      res.className = 'predict-result ' + (!answer ? 'free' : right ? 'right' : 'wrong');
      res.innerHTML = '<p class="predict-lead">你選的是「' + optOf(chosen)._html + '」。' + (!answer ? '' : right ? '猜對了。' : '答案是「' + (bAns ? bAns._html : '') + '」。') +
        (first && targets.length ? '後面的內容解鎖了。' : '') + '</p>' + (after ? '<div class="predict-exp">' + after.innerHTML + '</div>' : '') +
        '<div class="chal-actions"><button type="button" class="btn quiet" data-act="again">重新猜</button></div>';
    }
    function choose(key, quiet) {
      if (chosen || !optOf(key)) return;
      chosen = key; lock(false); render(!quiet); put(key);
      if (!quiet) { buzz(10); chMark(c, 'd', { c: key, r: answer ? key === answer : null }); }
    }
    function again() { chReplay(c); chosen = null; render(); put(''); if (opts[0]) opts[0].focus(); }
    box.addEventListener('click', function (e) { var b = e.target.closest ? e.target.closest('[data-opt]') : null; if (b && box.contains(b)) choose(b.getAttribute('data-opt')); });
    res.addEventListener('click', function (e) { if (e.target.closest && e.target.closest('[data-act="again"]')) again(); });
    c.reset = function (hard) { chosen = null; render(); put(''); if (hard) lock(true); };
    c.solve = function () { return false; }; c.achieve = function () { return false; };
    c.jump = function () { return el; };
    var r = chRec[c.id];
    if (r && r.c && optOf(r.c) && chView(c.id) === 'd') choose(r.c, true); else { lock(true); render(); }
  }

  /* ----- 3. match: drag items onto slots ----- */
  function Match(el, c) {
    var instant = el.dataset.check !== 'manual', view = 'play', sel = null, kb = false, cursor = -1;
    var pool = $('.chips', el), win = $('.match-win', el), q = $('.match-q', el), slotsBox = $('.slots', el);
    c.title = textOf(q) || c.id; chrome(el, c);
    if (win) win.classList.add('chal-win');
    var chips = $$('.chip', el).map(function (n, i) {
      if (n.tagName !== 'BUTTON') { n.tabIndex = 0; n.setAttribute('role', 'button'); } else n.type = 'button';
      n.setAttribute('aria-pressed', 'false');
      return { el: n, i: i, key: n.getAttribute('data-key') || String(i), label: n.getAttribute('data-label') || textOf(n), why: n.getAttribute('data-why') || '', okText: n.getAttribute('data-ok') || '', slot: null, locked: false };
    });
    var slots = $$('.slot', el).map(function (n, i) {
      var tray = node('div', 'slot-tray'); n.appendChild(tray); tray.setAttribute('data-ph', '放這裡');
      var acc = (n.getAttribute('data-accept') || '').split(/[\s,]+/).filter(Boolean), why = {};
      Array.prototype.slice.call(n.attributes).forEach(function (a) { if (a.name.indexOf('data-why-') === 0) why[a.name.slice(9)] = a.value; });
      return { el: n, tray: tray, i: i, accept: acc, cap: Math.max(1, Number(n.getAttribute('data-cap')) || acc.length), why: why, label: n.getAttribute('data-label') || textOf($('.slot-label', n)) || '第 ' + (i + 1) + ' 格', chips: [] };
    });
    if (pool) pool.setAttribute('data-ph', '項目都放進去了');
    var say = c.say, msg = msgBox(el, slotsBox), hint = Hints(el);
    var keyBox = node('div', 'chal-key');   // what the printed page shows instead of the game
    keyBox.innerHTML = '<p><b>解答</b></p><ul>' + slots.map(function (s) {
      return '<li>' + $('.slot-label', s.el).innerHTML + ' ← ' + chips.filter(function (ch) { return s.accept.indexOf(ch.key) >= 0; }).map(function (ch) { return ch.label; }).join('、') + '</li>';
    }).join('') + '</ul>';
    el.appendChild(keyBox);
    actions(el, c, [['check', '檢查', 'primary'], ['hint', '給我提示'], ['solve', '看解答', 'quiet'], ['again', '再玩一次', 'quiet']]);
    function needed(ch) { return slots.some(function (s) { return s.accept.indexOf(ch.key) >= 0; }); }
    function unplace(ch) { if (ch.slot) { ch.slot.chips.splice(ch.slot.chips.indexOf(ch), 1); ch.slot = null; } }
    function place(ch, s) { unplace(ch); ch.slot = s; s.chips.push(ch); }
    function layout() {
      chips.forEach(function (ch) { if (!ch.slot && pool) pool.appendChild(ch.el); });
      slots.forEach(function (s) { s.chips.forEach(function (ch) { s.tray.appendChild(ch.el); }); s.el.classList.toggle('full', s.chips.length >= s.cap); });
      chips.forEach(function (ch) { ch.el.classList.toggle('locked', ch.locked); ch.el.setAttribute('aria-disabled', String(ch.locked || view !== 'play')); });
      paint();
    }
    function paint() {
      el.classList.toggle('is-play', view === 'play'); el.classList.toggle('is-done', view === 'won'); el.classList.toggle('is-peek', view === 'peek');
      c.stEl.textContent = view === 'won' ? '已完成' : view === 'peek' ? '看了解答' : '進行中';
      el.classList.toggle('has-sel', !!sel);
      chips.forEach(function (ch) { ch.el.classList.toggle('sel', ch === sel); ch.el.setAttribute('aria-pressed', String(ch === sel)); });
      slots.forEach(function (s, i) {
        var can = !!sel && s.chips.length < s.cap && s.chips.indexOf(sel) < 0;
        s.el.classList.toggle('can-drop', can); s.el.classList.toggle('kb', kb && cursor === i);
        if (can) { s.tray.setAttribute('role', 'button'); s.tray.tabIndex = 0; s.tray.setAttribute('aria-label', '放到：' + s.label); }
        else { s.tray.removeAttribute('role'); s.tray.removeAttribute('tabindex'); s.tray.removeAttribute('aria-label'); }
      });
      if (pool) { pool.classList.toggle('can-drop', !!sel && !instant && !!sel.slot); pool.classList.toggle('kb', kb && cursor === slots.length); }
      var more = hint.k < hint.total;
      c.btn.check.hidden = instant || view !== 'play';
      c.btn.hint.hidden = view !== 'play' || !more; c.btn.hint.textContent = '給我提示（' + hint.k + ' / ' + hint.total + '）';
      c.btn.solve.hidden = view !== 'play'; c.btn.again.hidden = view === 'play';
      c.view = view;
    }
    function clearMarks() { chips.forEach(function (ch) { ch.el.classList.remove('ok', 'bad'); }); }
    function solvePlace() {
      chips.forEach(function (ch) { unplace(ch); });
      chips.forEach(function (ch) { var s = slots.filter(function (x) { return x.accept.indexOf(ch.key) >= 0 && x.chips.length < x.cap; })[0]; if (s) place(ch, s); });
    }
    function done(how, quiet) {
      view = how; sel = null; kb = false; chips.forEach(function (ch) { ch.locked = true; }); clearMarks(); msg(''); layout();
      if (quiet) return;
      el.classList.add('just'); setTimeout(function () { el.classList.remove('just'); }, 1400); buzz(18);
      chMark(c, how === 'won' ? 'd' : 's');
      say((how === 'won' ? '全部配對正確。' : '這是解答。') + '說明顯示在下面。');
    }
    function allRight() { return chips.every(function (ch) { return !needed(ch) || (ch.slot && ch.slot.accept.indexOf(ch.key) >= 0); }); }
    function fail(ch, s, why) {
      var text = why === 'full' ? '這一格已經放滿了。' : (s && s.why[ch.key]) || ch.why || '這個項目不屬於這一格，再想想。';
      msg('不太對。' + text, 'bad');
      if (s) { s.el.classList.add('bad'); setTimeout(function () { s.el.classList.remove('bad'); }, 1000); }
      buzz([12, 40, 12]);
    }
    function stale() {  // the feedback line belongs to the last attempt. A manual check's result stays until something moves (it lists what to fix).
      if (msg.kind === 'info' || (instant && msg.kind === 'bad')) msg('');
    }
    function pickUp(ch, keyed) {  // a new attempt
      sel = ch; kb = keyed; cursor = -1; stale(); paint();
      say(keyed ? '已抓起「' + ch.label + '」。用方向鍵選擇要放的那一格，Enter 放下，Esc 取消。' : '已選取「' + ch.label + '」。點一下要放的那一格。');
    }
    function drop(ch, tgt) {  // tgt: a slot, or null for the pool. Returns true when the item moved.
      if (view !== 'play' || ch.locked) return false;
      if (!tgt) { if (!instant && ch.slot) { unplace(ch); clearMarks(); layout(); say('「' + ch.label + '」放回待放區。'); return true; } return false; }
      if (ch.slot === tgt) return false;
      if (tgt.chips.length >= tgt.cap) { fail(ch, tgt, 'full'); return false; }
      if (instant) {
        if (tgt.accept.indexOf(ch.key) < 0) { fail(ch, tgt, 'wrong'); return false; }
        place(ch, tgt); ch.locked = true; sel = null; kb = false; layout();
        msg(ch.okText || '「' + ch.label + '」放進「' + tgt.label + '」了。', 'ok');
        if (allRight()) done('won');
        return true;
      }
      place(ch, tgt); clearMarks(); msg(''); sel = null; kb = false; layout();
      say('「' + ch.label + '」放進「' + tgt.label + '」。'); return true;
    }
    function checkNow() {
      var wrong = [], left = 0;
      clearMarks();
      chips.forEach(function (ch) {
        if (ch.slot) { if (ch.slot.accept.indexOf(ch.key) >= 0) ch.el.classList.add('ok'); else { wrong.push(ch); ch.el.classList.add('bad'); } }
        else if (needed(ch)) left++;
      });
      if (!wrong.length && !left) { done('won'); return; }
      var frag = document.createDocumentFragment(), p = node('p');
      p.textContent = (wrong.length ? '有 ' + wrong.length + ' 個放錯了' : '') + (wrong.length && left ? '，' : '') + (left ? '還有 ' + left + ' 個沒放' : '') + '。'; frag.appendChild(p);
      if (wrong.length) { var ul = node('ul'); wrong.forEach(function (ch) { var li = node('li'); li.textContent = '「' + ch.label + '」：' + (ch.slot.why[ch.key] || ch.why || '放的位置不對。'); ul.appendChild(li); }); frag.appendChild(ul); }
      msg(frag, 'bad');
    }
    function solveNow() { if (view !== 'play') return false; solvePlace(); hint.all(); done('peek'); return true; }
    function reset() {
      chReplay(c);
      chips.forEach(function (ch) { unplace(ch); ch.locked = false; }); view = 'play'; sel = null; kb = false; cursor = -1; hint.reset(); clearMarks(); msg('');
      layout();
    }
    el.addEventListener('click', function (e) {
      var b = e.target.closest ? e.target.closest('[data-act]') : null;
      if (b && el.contains(b)) {
        var a = b.getAttribute('data-act');
        if (a === 'check') checkNow(); else if (a === 'solve') solveNow(); else if (a === 'again') { reset(); say('已重置，可以再玩一次。'); }
        else if (a === 'hint') { var t = hint.next(); paint(); if (t) say('提示 ' + hint.k + '：' + t); }
        return;
      }
      if (view !== 'play') return;
      var cn = e.target.closest ? e.target.closest('.chip') : null, chip = cn && chips.filter(function (x) { return x.el === cn; })[0];
      var sn = e.target.closest ? e.target.closest('.slot') : null, slot = sn && slots.filter(function (x) { return x.el === sn; })[0];
      var keyed = e.detail === 0;  // keyboard (or script) activation
      if (chip && sel && chip !== sel && chip.slot && slot) chip = null;   // holding one and tapping an item that already sits in a slot: that means "this slot"
      if (chip) {
        if (chip.locked) return;
        if (sel === chip) {
          if (keyed && cursor >= 0) { var held = chip; if (drop(chip, cursor < slots.length ? slots[cursor] : null)) held.el.focus(); else paint(); }
          else if (keyed) { say('請先用方向鍵選一格，再按 Enter。Esc 取消。'); }
          else { sel = null; kb = false; stale(); paint(); say('放開了「' + chip.label + '」。'); }
        } else pickUp(chip, keyed);
        return;
      }
      if (sel && slot) {
        var ch = sel;
        if (drop(ch, slot)) { if (keyed) ch.el.focus(); }
        else { if (!keyed) { sel = null; kb = false; } paint(); }   // a wrong tap puts the item back, as a wrong drag does; pick it up again to retry
        return;
      }
      if (sel && !instant && pool && e.target.closest('.chips')) { drop(sel, null); return; }
      if (!sel && slot && !keyed) msg('先點一個項目，再點要放的那一格。', 'info');
    });
    el.addEventListener('keydown', function (e) {
      if (!sel) return;
      var k = e.key, n = slots.length + (!instant && sel.slot ? 1 : 0);
      if (k === 'Escape') { e.preventDefault(); e.stopPropagation(); var s0 = sel; sel = null; kb = false; cursor = -1; stale(); paint(); say('取消，「' + s0.label + '」還在原處。'); s0.el.focus(); return; }
      if (!/^Arrow|^Home$|^End$/.test(k) || !n || !e.target.closest('.chip')) return;
      e.preventDefault(); kb = true;
      if (k === 'ArrowRight' || k === 'ArrowDown') cursor = cursor < 0 ? 0 : (cursor + 1) % n; else if (k === 'ArrowLeft' || k === 'ArrowUp') cursor = cursor < 0 ? n - 1 : (cursor + n - 1) % n;
      else if (k === 'Home') cursor = 0; else cursor = n - 1;
      paint();
      say(cursor < slots.length ? '目標：第 ' + (cursor + 1) + ' 格，「' + slots[cursor].label + '」' + (slots[cursor].chips.length >= slots[cursor].cap ? '，已經滿了' : '') + '。' : '目標：放回待放區。');
    });
    Dragger(el, {
      pick: function (t) {
        var n = t.closest && t.closest('.chip'); if (!n || !el.contains(n) || view !== 'play') return null;
        var ch = chips.filter(function (x) { return x.el === n; })[0]; return ch && !ch.locked ? n : null;
      },
      start: function () { sel = null; kb = false; stale(); paint(); },
      over: function (it, hit) {
        slots.forEach(function (s) { s.el.classList.remove('over'); }); if (pool) pool.classList.remove('over');
        if (!it || !hit) return;
        var sn = hit.closest('.slot'); if (sn && el.contains(sn)) sn.classList.add('over'); else if (pool && hit.closest('.chips') === pool) pool.classList.add('over');
      },
      drop: function (it, hit) {
        var ch = chips.filter(function (x) { return x.el === it; })[0]; if (!ch) return false;
        var sn = hit && hit.closest ? hit.closest('.slot') : null, tgt = sn ? slots.filter(function (x) { return x.el === sn; })[0] : null;
        if (tgt) return drop(ch, tgt);
        if (hit && pool && hit.closest('.chips') === pool) return drop(ch, null);
        return false;
      }
    });
    c.reset = function () { reset(); }; c.solve = solveNow; c.achieve = function () { return false; }; c.jump = function () { return el; };
    var v0 = chView(c.id);
    if (v0 === 'd') { solvePlace(); done('won', true); } else if (v0 === 's') { solvePlace(); hint.all(); done('peek', true); } else layout();
  }

  /* ----- 4. order: put the steps in order ----- */
  function Order(ol, c) {
    var instant = ol.dataset.check !== 'manual', view = 'play', grab = null, sel = null;
    var prev = ol.previousElementSibling, box = node('div', 'order-box'); ol.parentNode.insertBefore(box, ol);
    if (prev && prev.classList.contains('order-q')) box.appendChild(prev);
    box.appendChild(ol);
    var nx = box.nextElementSibling, win = null;
    while (nx && (nx.classList.contains('order-win') || nx.classList.contains('hint'))) { var cur = nx; nx = nx.nextElementSibling; box.appendChild(cur); if (cur.classList.contains('order-win')) win = cur; }
    if (win) win.classList.add('chal-win');
    c.title = textOf($('.order-q', box)) || c.id; chrome(box, c);
    ol.setAttribute('role', 'list');
    var items = $$(':scope > li', ol).map(function (n, i) {
      var b = node('button', 'ord-b'); while (n.firstChild) b.appendChild(n.firstChild);
      var t = node('span', 'ord-t'); while (b.firstChild) t.appendChild(b.firstChild); b.appendChild(t);
      var tag = node('span', 'ord-tag', '放到這裡'); tag.setAttribute('aria-hidden', 'true'); b.appendChild(tag);
      b.setAttribute('aria-pressed', 'false'); b.setAttribute('aria-roledescription', '可排序的項目'); n.appendChild(b);
      return { el: n, btn: b, i: i, pos: Number(n.getAttribute('data-pos')) || i + 1, why: n.getAttribute('data-why') || '', label: n.getAttribute('data-label') || textOf(t), locked: false };
    });
    var seq = items.slice(), say = c.say, msg = msgBox(box, ol), hint = Hints(box);
    var keyBox = node('div', 'chal-key');
    keyBox.innerHTML = '<p><b>解答</b></p><ol>' + items.slice().sort(function (a, b) { return a.pos - b.pos; }).map(function (it) { return '<li>' + $('.ord-t', it.el).innerHTML + '</li>'; }).join('') + '</ol>';
    box.appendChild(keyBox);
    actions(box, c, [['check', '檢查順序', 'primary'], ['hint', '給我提示'], ['solve', '看解答', 'quiet'], ['again', '再玩一次', 'quiet']]);
    function moveSeq(arr, it, j) {  // insertion; fixed (locked) items keep their index
      var free = arr.filter(function (x) { return !x.locked; }), from = free.indexOf(it), to = free.indexOf(arr[j]);
      if (from < 0 || to < 0) return null;
      free.splice(from, 1); free.splice(to, 0, it);
      var out = new Array(arr.length), k = 0, i;
      arr.forEach(function (x, n) { if (x.locked) out[n] = x; });
      for (i = 0; i < out.length; i++) if (!out[i]) out[i] = free[k++];
      return out;
    }
    function idx(it) { return seq.indexOf(it); }
    function itemOf(n) { var li = n && n.closest ? n.closest('li') : null; return li && li.parentNode === ol ? items.filter(function (x) { return x.el === li; })[0] : null; }
    function render(focus) {
      seq.forEach(function (it) { ol.appendChild(it.el); });
      items.forEach(function (it) {
        var on = it === sel || !!(grab && grab.it === it);
        it.el.classList.toggle('locked', it.locked); it.el.classList.toggle('sel', on);
        it.btn.setAttribute('aria-pressed', String(on)); it.btn.setAttribute('aria-disabled', String(it.locked || view !== 'play'));
      });
      box.classList.toggle('has-sel', !!sel || !!grab);
      box.classList.toggle('is-play', view === 'play'); box.classList.toggle('is-done', view === 'won'); box.classList.toggle('is-peek', view === 'peek');
      c.stEl.textContent = view === 'won' ? '已完成' : view === 'peek' ? '看了解答' : '進行中';
      var more = hint.k < hint.total;
      c.btn.check.hidden = instant || view !== 'play'; c.btn.hint.hidden = view !== 'play' || !more; c.btn.hint.textContent = '給我提示（' + hint.k + ' / ' + hint.total + '）';
      c.btn.solve.hidden = view !== 'play'; c.btn.again.hidden = view === 'play'; c.view = view;
      if (focus) { try { focus.btn.focus(); } catch (e) {} }
    }
    function clearMarks() { items.forEach(function (it) { it.el.classList.remove('ok', 'bad'); }); }
    function stale() { if (instant && msg.kind === 'bad') msg(''); }   // a new attempt: the last "wrong" line no longer applies (a manual check's result stays)
    function lockFixed() { seq.forEach(function (it, i) { if (it.pos - 1 === i) it.locked = true; }); }
    function finish(how, quiet) {
      seq = items.slice().sort(function (a, b) { return a.pos - b.pos; }); items.forEach(function (it) { it.locked = true; }); view = how; sel = null; grab = null; clearMarks(); msg('');
      render();
      if (quiet) return;
      box.classList.add('just'); setTimeout(function () { box.classList.remove('just'); }, 1400); buzz(18);
      chMark(c, how === 'won' ? 'd' : 's');
      say((how === 'won' ? '順序正確。' : '這是解答。') + '說明顯示在下面。');
    }
    function failMove(it) {
      var text = it.why || '這一項不是放在這個位置。';
      msg('不太對。' + text, 'bad');
      it.el.classList.add('bad'); setTimeout(function () { it.el.classList.remove('bad'); }, 1000); buzz([12, 40, 12]);
    }
    function accept(it, at, focus) {
      lockFixed(); sel = null; grab = null; render(focus);
      msg('「' + it.label + '」放對了，固定在第 ' + (at + 1) + ' 位。', 'ok');
      if (items.every(function (x) { return x.locked; })) finish('won');
    }
    function tryMove(it, j, focus) {  // put `it` where item j is. Returns true when the order changed.
      if (view !== 'play' || it.locked) return false;
      var next = moveSeq(seq, it, j);
      if (!next) { msg('這一格已經固定了。', 'bad'); return false; }
      if (next.every(function (x, i) { return x === seq[i]; })) return false;
      if (instant) {
        var at = next.indexOf(it);
        if (at !== it.pos - 1) { failMove(it); return false; }
        seq = next; accept(it, at, focus); return true;
      }
      seq = next; clearMarks(); msg(''); sel = null; render(focus); it.el.classList.add('moved'); setTimeout(function () { it.el.classList.remove('moved'); }, 900);
      say('「' + it.label + '」移到第 ' + (idx(it) + 1) + ' 位，共 ' + seq.length + ' 位。');
      return true;
    }
    function checkNow() {
      clearMarks();
      var wrong = seq.filter(function (it, i) { return it.pos - 1 !== i; });
      if (!wrong.length) { finish('won'); return; }
      seq.forEach(function (it, i) { it.el.classList.add(it.pos - 1 === i ? 'ok' : 'bad'); });
      var frag = document.createDocumentFragment(), p = node('p');
      p.textContent = seq.length + ' 項裡有 ' + (seq.length - wrong.length) + ' 項的位置是對的，' + wrong.length + ' 項不對（紅框）。'; frag.appendChild(p);
      var ul = node('ul'); wrong.forEach(function (it) { if (!it.why) return; var li = node('li'); li.textContent = '「' + it.label + '」：' + it.why; ul.appendChild(li); });
      if (ul.firstChild) frag.appendChild(ul);
      msg(frag, 'bad');
    }
    function reset() { chReplay(c); items.forEach(function (it) { it.locked = false; }); seq = items.slice(); view = 'play'; sel = null; grab = null; hint.reset(); clearMarks(); msg(''); render(); }
    function solveNow() { if (view !== 'play') return false; hint.all(); finish('peek'); return true; }
    box.addEventListener('click', function (e) {
      var b = e.target.closest ? e.target.closest('[data-act]') : null;
      if (b && box.contains(b)) {
        var a = b.getAttribute('data-act');
        if (a === 'check') checkNow(); else if (a === 'solve') solveNow(); else if (a === 'again') { reset(); say('已重置，可以再玩一次。'); }
        else if (a === 'hint') { var t = hint.next(); render(); if (t) say('提示 ' + hint.k + '：' + t); }
        return;
      }
      var it = itemOf(e.target); if (!it || view !== 'play') return;
      if (e.detail === 0) {  // keyboard: Enter / Space picks it up, and puts it down where it is
        if (grab && grab.it === it) {
          var g = grab; grab = null;
          if (instant) { var at = idx(it); if (at !== it.pos - 1) { seq = g.orig; render(it); failMove(it); return; } accept(it, at, it); return; }
          render(it); say('放下了，「' + it.label + '」在第 ' + (idx(it) + 1) + ' 位。'); return;
        }
        if (it.locked) { say('「' + it.label + '」已經固定。'); return; }
        if (grab) seq = grab.orig;
        grab = { it: it, orig: seq.slice() }; sel = null; stale(); render(it);
        say('已抓起「' + it.label + '」，目前第 ' + (idx(it) + 1) + ' 位，共 ' + seq.length + ' 位。上下方向鍵移動，Enter 放下，Esc 取消。');
        return;
      }
      if (sel && sel !== it) { var s = sel; sel = null; if (!tryMove(s, idx(it), s)) render(); return; }
      if (sel === it) { sel = null; render(); say('放開了。'); return; }
      if (it.locked) return;
      sel = it; stale(); render(); say('已選取「' + it.label + '」。點一下要放到的位置。');
    });
    box.addEventListener('keydown', function (e) {
      var it = itemOf(e.target); if (!it) return;
      if (e.key === 'Escape' && (grab || sel)) { e.preventDefault(); e.stopPropagation(); if (grab) seq = grab.orig; grab = null; sel = null; stale(); render(it); say('取消，「' + it.label + '」回到原位。'); return; }
      if (grab && grab.it === it && /^Arrow(Up|Down|Left|Right)$/.test(e.key)) {
        e.preventDefault();
        var dir = e.key === 'ArrowUp' || e.key === 'ArrowLeft' ? -1 : 1, j = idx(it) + dir;
        while (j >= 0 && j < seq.length && seq[j].locked) j += dir;
        if (j < 0 || j >= seq.length) { say('已經在' + (dir < 0 ? '最前面' : '最後面') + '。'); return; }
        var next = moveSeq(seq, it, j); if (!next) return;
        seq = next; render(it); say('第 ' + (idx(it) + 1) + ' 位，共 ' + seq.length + ' 位。');
      }
    });
    Dragger(box, {
      pick: function (t) { var it = itemOf(t); return it && view === 'play' && !it.locked ? it.el : null; },
      start: function () { sel = null; grab = null; stale(); render(); },
      over: function (it, hit) {
        items.forEach(function (x) { x.el.classList.remove('over'); });
        if (!it || !hit) return; var t = itemOf(hit); if (t && t.el !== it && !t.locked) t.el.classList.add('over');
      },
      drop: function (it, hit) { var m = itemOf(it), t = itemOf(hit); if (!m || !t || t === m) return false; return tryMove(m, idx(t), m); }
    });
    c.reset = function () { reset(); }; c.solve = solveNow; c.achieve = function () { return false; }; c.jump = function () { return box; };
    var v0 = chView(c.id);
    if (v0 === 'd') finish('won', true); else if (v0 === 's') { hint.all(); finish('peek', true); } else render();
  }

  /* ----- build, progress, contents column, final review ----- */
  function Challenges() {
    $$('.goal, .predict, .match, ol.order').forEach(function (el) {
      if (el.closest('.canvas')) return;   // challenges are not supported on a zoomable canvas
      var type = el.classList.contains('goal') ? 'goal' : el.classList.contains('predict') ? 'predict' : el.classList.contains('match') ? 'match' : 'order';
      var sec = el.closest('.sec'), id = el.getAttribute('data-id');
      if (!id) { id = (sec ? sec.id : 'doc') + ':' + type + ':' + chList.length; if (window.console) console.warn('[explorable] a ' + type + ' has no data-id; using "' + id + '"'); }
      if (chById[id]) { if (window.console) console.warn('[explorable] duplicate challenge data-id "' + id + '"'); return; }
      var c = { id: id, type: type, el: el, secEl: sec, secId: sec ? sec.id : '', locked: false, prev: [], view: 'play', n: 0, total: 0, title: id };
      chById[id] = c; chList.push(c);
    });
    var bySec = {};
    chList.forEach(function (c) {
      var k = c.secId || '_'; (bySec[k] = bySec[k] || []).push(c); c.n = bySec[k].length;
      if (c.type === 'goal') { c.fig = c.el.closest('.fig'); chList.forEach(function (p) { if (p !== c && p.type === 'goal' && p.fig === c.fig && p.n && p.n < c.n) c.prev.push(p); }); }
    });
    chList.forEach(function (c) { c.total = bySec[c.secId || '_'].length; });
    chList.forEach(function (c) {
      if (c.type === 'goal') Goal(c.el, c); else if (c.type === 'predict') Predict(c.el, c); else if (c.type === 'match') Match(c.el, c); else Order(c.el, c);
      c.tag.textContent = c.total > 1 ? '挑戰 ' + c.n + ' / ' + c.total : '挑戰';
    });
    chUnlock();
    chList.forEach(function (c) { if (c.check) c.check(); });
    Object.keys(bySec).forEach(function (k) {   // a small, quiet line under the section's question: squares, so they are not mistaken for the card dots
      var items = bySec[k], sec = items[0].secEl; if (!sec) return;
      var prog = node('p', 'chal-prog', '<span class="chal-prog-t">挑戰</span><span class="chal-dots" aria-hidden="true">' + items.map(function () { return '<i></i>'; }).join('') + '</span><span class="chal-prog-n" aria-hidden="true"></span>');
      prog.setAttribute('role', 'img');
      var ask = $(':scope > .ask', sec), h2 = $(':scope > h2', sec), anchor = ask || h2;
      if (anchor) anchor.parentNode.insertBefore(prog, anchor.nextSibling); else sec.insertBefore(prog, sec.firstChild);
      var num = $('h2 .n', sec);
      chSecs.push({ id: sec.id, el: sec, items: items, prog: prog, dots: $$('.chal-dots i', prog), num: $('.chal-prog-n', prog), marks: [], name: (num ? num.textContent + ' ' : '') + (sec.dataset.title || '') });
    });
  }
  function chNav() {  // marks on the contents column and on the phone's contents sheet
    chSecs.forEach(function (s) {
      $$('.toc a[href="#' + s.id + '"], .pg-list a[href="#' + s.id + '"]').forEach(function (a) {
        var m = node('span', 'ch-mk', s.items.map(function () { return '<i></i>'; }).join('')); m.setAttribute('role', 'img'); a.appendChild(m); s.marks.push(m);
      });
    });
    chPaint();
  }
  function chPaint() {
    chSecs.forEach(function (s) {
      var d = 0, v = 0;
      s.items.forEach(function (c, i) {
        var st = chStatus(c.id), cls = st === 'done' ? 'd' : st === 'solved' ? 's' : ''; if (st === 'done') d++; else if (st === 'solved') v++;
        if (s.dots[i]) s.dots[i].className = cls;
        s.marks.forEach(function (m) { if (m.children[i]) m.children[i].className = cls; });
      });
      var t = '本段挑戰：完成 ' + (d + v) + ' / ' + s.items.length + (v ? '（其中 ' + v + ' 個看了解答）' : '');
      s.num.textContent = (d + v) + ' / ' + s.items.length; s.prog.setAttribute('aria-label', t);
      s.marks.forEach(function (m) { m.setAttribute('aria-label', t); });
    });
    chReview();
  }
  function chReview() {
    var rev = $('#review'); if (!rev || !chList.length) return;
    var box = $('#review-chal');
    if (!box) {
      box = node('div'); box.id = 'review-chal'; rev.appendChild(box);
      box.addEventListener('click', function (e) {
        var a = e.target.closest ? e.target.closest('[data-chal]') : null;
        if (a) { e.preventDefault(); var c = chById[a.getAttribute('data-chal')], t = c && c.jump && c.jump(); if (t) reveal(t); return; }
        if (e.target.closest && e.target.closest('#review-chal-reset')) resetChallenges();
      });
    }
    var d = 0, v = 0, rows = '';
    chList.forEach(function (c) {
      var st = chStatus(c.id); if (st === 'done') d++; else if (st === 'solved') v++;
      var sec = chSecs.filter(function (s) { return s.id === c.secId; })[0], tgt = c.jump && c.jump(); if (tgt && !tgt.id) tgt.id = nid('j');
      rows += '<li><span class="rv-t"><span class="rv-st ' + st + '">' + (st === 'done' ? (c.type === 'predict' ? '已作答' : '自己達成') : st === 'solved' ? '看了解答' : '還沒做') + '</span>' +
        '<span class="rv-q"></span><small></small></span><a href="#' + (tgt ? tgt.id : '') + '" data-chal="' + c.id.replace(/"/g, '') + '">回到這裡</a></li>';
    });
    var rest = chList.length - d - v;
    box.innerHTML = '<h3>挑戰</h3><div class="tally"><b>' + (d + v) + ' / ' + chList.length + '</b><span>個完成' + (v ? '（自己達成 ' + d + ' 個，看了解答 ' + v + ' 個）' : '') + (rest ? '，還有 ' + rest + ' 個沒做' : '') + '</span></div>' +
      '<ul class="rv-chal">' + rows + '</ul><div class="card-actions"><button class="btn" type="button" id="review-chal-reset">全部重玩</button></div>';
    $$('.rv-chal > li', box).forEach(function (li, i) {
      var c = chList[i], s = chSecs.filter(function (x) { return x.id === c.secId; })[0];
      $('.rv-q', li).textContent = c.title.length > 44 ? c.title.slice(0, 44) + '…' : c.title; $('small', li).textContent = s ? s.name : '';
    });
  }
  function resetChallenges() {  // clears every record and puts every challenge back to the start (the figures keep their state)
    chRec = {}; chSave();
    chList.forEach(function (c) { c.reset(true); });
    chUnlock(); chPaint();
    document.dispatchEvent(new CustomEvent('challenge:change', { detail: { id: null, type: 'all', section: null, status: 'todo', previous: null } }));
  }
  function chInfo(c) { return { id: c.id, section: c.secId, sectionTitle: (c.secEl && c.secEl.dataset.title) || '', type: c.type, status: chStatus(c.id), title: c.title }; }

  function init() {
    Layout();
    Chrome();
    $$('.fig').forEach(Fig);
    $$('.cards').forEach(Deck);
    decks.forEach(function (d) { d.draw(); });
    Terms();
    $$('.canvas').forEach(Canvas);
    Tables();
    Challenges();
    Scrollers();
    Pager();
    chNav();
  }
  window.explorable = {
    fig: function (sel) { var el = typeof sel === 'string' ? $(sel) : sel; return el && el._fig; }, store: store, cards: allCards,
    canvas: function (sel) { var el = typeof sel === 'string' ? $(sel) : sel; return el && el._cv; },   // { fit, zoomIn, zoomOut, fullscreen, refresh, state }
    textSize: function () { return fs; },
    challenges: function () { return chList.map(chInfo); },   // [{ id, section, sectionTitle, type: goal|predict|match|order, status: todo|done|solved, title }]
    challenge: function (id) {                                // { id, type, status(), achieve(), solve(), reset() } or null
      var c = chById[id]; if (!c) return null;
      return { id: c.id, type: c.type, status: function () { return chStatus(c.id); },
        achieve: function () { return c.achieve ? !!c.achieve() : false; }, solve: function () { return c.solve ? !!c.solve() : false; },
        reset: function () { c.reset(); chUnlock(); chPaint(); } };
    },
    resetChallenges: resetChallenges
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
