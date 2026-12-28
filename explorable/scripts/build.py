#!/usr/bin/env python3
"""Assemble an explorable article.

    python3 build.py article.src.html out.html [--package <dir>]

The source is a fragment: a front-matter comment, an optional glossary, then <section class="sec"> blocks.
The build inlines fonts, styles and the kit so the result is one offline file, and lints the article
against the skill's rules. Fix every WARN before you show the page to anyone.

With --package <dir> it also writes <dir>/<docId>/index.html (a copy of out.html) and manifest.json
(card list with plain-text fallbacks) for the review app.
"""
import datetime, hashlib, html, json, os, re, shutil, sys

HERE = os.path.dirname(os.path.abspath(__file__))
ASSETS = os.path.join(HERE, '..', 'assets')


def read(name):
    with open(os.path.join(ASSETS, name), encoding='utf-8') as f:
        return f.read()


def front_matter(src):
    m = re.search(r'<!--\s*explorable\s*\n(.*?)-->', src, flags=re.S)
    meta = {}
    if m:
        for line in m.group(1).splitlines():
            if ':' in line:
                k, v = line.split(':', 1)
                meta[k.strip()] = v.strip()
        src = src[:m.start()] + src[m.end():]
    return meta, src


def expr_vars(expr):
    out = set()
    for clause in re.split(r'[|&]', expr):
        m = re.match(r'\s*!?\s*([\w-]+)', clause)
        if m:
            out.add(m.group(1))
    return out


def plain(s):
    return re.sub(r'\s+', ' ', html.unescape(re.sub(r'<[^>]+>', '', s))).strip()


def parse_cards(src):
    """Every .card in document order, with its section, effective data-ref and data-id (None if missing)."""
    cards = []
    for s in re.finditer(r'<section\b([^>]*)>(.*?)</section>', src, flags=re.S):
        attrs, body = s.group(1), s.group(2)
        sid = re.search(r'(?<![\w-])id="([^"]+)"', attrs)
        title = re.search(r'data-title="([^"]+)"', attrs)
        sid = sid.group(1) if sid else ''
        starts = [(m.start(), m.group(1)) for m in re.finditer(r'<div\s+class="cards"([^>]*)>', body)]
        for m in re.finditer(r'<div\s+class="card"([^>]*)>\s*<p class="q">(.*?)</p>\s*<div class="a">(.*?)</div>\s*</div>', body, flags=re.S):
            own = re.search(r'data-ref="([^"]+)"', m.group(1))
            grp = [a for pos, a in starts if pos < m.start()]
            grp_ref = re.search(r'data-ref="([^"]+)"', grp[-1]) if grp else None
            cid = re.search(r'(?<![\w-])data-id="([^"]*)"', m.group(1))
            cards.append({
                'sid': sid,
                'sectionTitle': html.unescape(title.group(1)) if title else '',
                'ref': own.group(1) if own else grp_ref.group(1) if grp_ref else '#' + sid,
                'data_id': cid.group(1) if cid else None,
                'q': m.group(2), 'a': m.group(3),
            })
    return cards


def div_body(src, pos):
    """The inside of the <div> whose opening tag ends at pos (balanced against nested divs)."""
    depth, i = 1, pos
    for m in re.finditer(r'<(/?)div\b[^>]*>', src[pos:]):
        depth += -1 if m.group(1) else 1
        if depth == 0:
            return src[pos:pos + m.start()]
    return src[pos:]


CHAL_TYPES = ('goal', 'predict', 'match', 'order')
ATTRS = r'(?:[^>"\']|"[^"]*"|\'[^\']*\')*'   # the inside of a tag, where a quoted value may contain > (data-goal="t>=44")


def tag_body(src, m):
    """The inside of the element whose opening tag is match m (balanced against nested tags of the same name)."""
    tag, depth, pos = m.group('tag'), 1, m.end()
    for t in re.finditer(r'<(/?)%s\b[^>]*>' % tag, src[pos:]):
        depth += -1 if t.group(1) else 1
        if depth == 0:
            return src[pos:pos + t.start()]
    return src[pos:]


def find_challenges(src):
    """Every challenge element (goal, predict, match, ol.order) in document order:
    dict(type, attrs, body, pos, id, sid)."""
    sec_spans = [(s.start(), s.end(), (re.search(r'(?<![\w-])id="([^"]+)"', s.group(1)) or [None, ''])[1])
                 for s in re.finditer(r'<section\b([^>]*)>(.*?)</section>', src, flags=re.S)]
    out = []
    for m in re.finditer(r'<(?P<tag>div|ol|ul|section|aside|p)\b(?P<attrs>' + ATTRS + r')>', src):
        cm = re.search(r'class="([^"]*)"', m.group('attrs'))
        toks = cm.group(1).split() if cm else []
        kind = next((t for t in CHAL_TYPES if t in toks), None)
        if not kind or (kind == 'order' and m.group('tag') != 'ol') or (kind != 'order' and m.group('tag') == 'ol'):
            continue
        did = re.search(r'(?<![\w-])data-id="([^"]*)"', m.group('attrs'))
        sid = next((s[2] for s in sec_spans if s[0] <= m.start() < s[1]), '')
        out.append({'type': kind, 'attrs': m.group('attrs'), 'body': tag_body(src, m), 'pos': m.start(), 'end': m.end(),
                    'id': did.group(1) if did else None, 'sid': sid})
    return out


def lint_challenges(src, w):
    """Lint for goal / predict / match / order. Variables used by a goal are checked per figure in lint()."""
    chs = find_challenges(src)
    seen = {}
    for c in chs:
        label = c['id'] or '(no id)'
        where = f'#{c["sid"]}: ' if c['sid'] else ''
        if c['id'] is None or c['id'] == '':
            w(f'{where}{c["type"]} has no data-id (needed so progress survives edits)')
        else:
            if not re.fullmatch(r'[a-z0-9-]+', c['id']):
                w(f'{where}{c["type"]} data-id "{c["id"]}": use only a-z, 0-9 and "-"')
            seen.setdefault(c['id'], []).append(c['sid'])
        body, attrs = c['body'], c['attrs']
        if c['type'] == 'goal':
            if 'data-goal' not in attrs and 'data-manual' not in attrs:
                w(f'{where}goal "{label}" has no data-goal (an expression over the figure state), and is not marked data-manual')
            if 'goal-win' not in body:
                w(f'{where}goal "{label}" has no .goal-win: say why this is the answer')
        elif c['type'] == 'predict':
            keys = re.findall(r'data-opt="([^"]*)"', body)
            ans = re.search(r'data-answer="([^"]*)"', attrs)
            if len(keys) < 2:
                w(f'{where}predict "{label}" needs at least two options (data-opt)')
            if ans and ans.group(1) not in keys:
                w(f'{where}predict "{label}": data-answer="{ans.group(1)}" is not one of its options ({", ".join(keys) or "none"})')
            for k in re.findall(r'class="predict-after"[^>]*data-for="([^"]*)"|data-for="([^"]*)"[^>]*class="predict-after"', body):
                k = k[0] or k[1]
                if k not in keys:
                    w(f'{where}predict "{label}": .predict-after data-for="{k}" is not one of its options')
            if 'predict-after' not in body:
                w(f'{where}predict "{label}" has no .predict-after: explain the answer')
        elif c['type'] == 'match':
            chips = re.findall(r'<(?:button|div|span)\b' + ATTRS + r'>', body)
            chips = [t for t in chips if re.search(r'class="[^"]*\bchip\b', t)]
            ckeys = [(re.search(r'data-key="([^"]*)"', t) or [None, ''])[1] for t in chips]
            if '' in ckeys:
                w(f'{where}match "{label}": a .chip has no data-key')
            if len(set(ckeys)) != len(ckeys):
                w(f'{where}match "{label}": two chips share a data-key')
            for s in (x for x in re.finditer(r'<div\b' + ATTRS + r'>', body) if re.search(r'class="[^"]*\bslot\b', x.group(0))):
                acc = re.search(r'data-accept="([^"]*)"', s.group(0))
                keys = [k for k in re.split(r'[\s,]+', acc.group(1)) if k] if acc else []
                if not keys or not any(k in ckeys for k in keys):
                    lab = re.search(r'class="slot-label"[^>]*>(.*?)</span>', body[s.end():], flags=re.S)
                    w(f'{where}match "{label}": a .slot ("{plain(lab.group(1))[:20] if lab else ""}") accepts no existing chip (data-accept="{acc.group(1) if acc else ""}")')
            if 'match-win' not in body:
                w(f'{where}match "{label}" has no .match-win: say why this is the answer')
        else:  # order
            pos = [int(x) if x.isdigit() else None for x in re.findall(r'<li\b[^>]*data-pos="([^"]*)"', body)]
            n = len(re.findall(r'<li\b', body))
            if n < 2:
                w(f'{where}order "{label}" needs at least two items')
            elif None in pos or len(pos) != n or sorted(pos) != list(range(1, n + 1)):
                w(f'{where}order "{label}": every <li> needs a data-pos, and together they must be 1..{n}')
            elif pos == sorted(pos):
                w(f'{where}order "{label}": the source order is already the correct answer. Write the <li> in a different order (it is shown as written, not shuffled)')
    for cid, ws in seen.items():
        if len(ws) > 1:
            w(f'duplicate challenge data-id "{cid}" on {len(ws)} challenges ({", ".join("#" + x for x in ws)})')
    for m in re.finditer(r'<div\b([^>]*\bclass="[^"]*\bcanvas\b[^"]*"[^>]*)>', src):
        end = m.end() + len(div_body(src, m.end()))
        for c in chs:
            if m.end() <= c['pos'] < end:
                w(f'{"#" + c["sid"] + ": " if c["sid"] else ""}{c["type"]} "{c["id"] or ""}" is inside a .canvas: challenges are not supported there (the canvas pans and zooms)')
    ids = {c['id'] for c in chs if c['type'] == 'predict' and c['id']}
    for r in re.findall(r'data-reveal="([^"]*)"', src):
        if r not in ids:
            w(f'data-reveal="{r}" matches no predict data-id')
    return chs


def lint(src, meta):
    warns = []
    w = warns.append
    for key in ('title', 'lede'):
        if not meta.get(key):
            w(f'front matter: missing "{key}"')

    glossary = {}
    g = re.search(r'<script[^>]*id="glossary"[^>]*>(.*?)</script>', src, flags=re.S)
    if g:
        try:
            glossary = json.loads(g.group(1))
        except ValueError as e:
            w(f'glossary: invalid JSON ({e})')
    for m in re.finditer(r'<(\w+)[^>]*class="t"[^>]*>(.*?)</\1>', src, flags=re.S):
        k = re.search(r'data-k="([^"]+)"', m.group(0))
        key = k.group(1) if k else re.sub(r'<[^>]+>', '', m.group(2)).strip()
        if key not in glossary:
            w(f'term "{key}" has no glossary entry')
    used_terms = set()
    for m in re.finditer(r'<(\w+)[^>]*class="t"[^>]*>(.*?)</\1>', src, flags=re.S):
        k = re.search(r'data-k="([^"]+)"', m.group(0))
        used_terms.add(k.group(1) if k else re.sub(r'<[^>]+>', '', m.group(2)).strip())
    for key in glossary:
        if key not in used_terms:
            w(f'glossary entry "{key}" is never used in the text')

    ids = set(re.findall(r'(?<![\w-])id="([^"]+)"', src))
    sections = list(re.finditer(r'<section\b([^>]*)>(.*?)</section>', src, flags=re.S))
    if not sections:
        w('no <section class="sec"> found')
    kinds = {}
    toc = []
    for s in sections:
        attrs, body = s.group(1), s.group(2)
        sid = re.search(r'(?<![\w-])id="([^"]+)"', attrs)
        title = re.search(r'data-title="([^"]+)"', attrs)
        if not sid or not title:
            w('a section is missing id or data-title')
            continue
        sid, title = sid.group(1), title.group(1)
        toc.append((sid, title))
        if 'data-plain' in attrs:
            continue
        figs = list(re.finditer(r'<figure\b([^>]*class="fig"[^>]*)>(.*?)</figure>', body, flags=re.S))
        if not figs:
            w(f'#{sid}: no figure. Every major section needs one interaction or chart (or mark the section data-plain)')
        if not re.search(r'class="ask"', body):
            w(f'#{sid}: no <p class="ask">: state the one question this section answers')
        for f in figs:
            fattrs, fbody = f.group(1), f.group(2)
            kind = re.search(r'data-kind="([^"]+)"', fattrs)
            if not kind:
                w(f'#{sid}: a figure has no data-kind')
            else:
                kinds.setdefault(kind.group(1), []).append(sid)
            if 'class="try"' not in fbody:
                w(f'#{sid}: figure has no <span class="try"> prompt in its figcaption (what to do, and what to notice)')
            if 'fig-bar' not in fbody or 'fig-body' not in fbody:
                w(f'#{sid}: figure needs .fig-bar and .fig-body')
            # state variables: every variable an element reacts to must be written by some control
            written = set(re.findall(r'data-var="([\w-]+)"', fbody)) | set(re.findall(r'data-toggle="([\w-]+)"', fbody))
            for sets in re.findall(r'data-set="([^"]+)"', fbody) + re.findall(r'data-state="([^"]+)"', fattrs):
                written |= {p.split('=')[0].strip() for p in sets.split(';') if '=' in p}
            # a predict that hides or sits in this figure writes predicted / predictRight (or <data-var> / <data-var>Right)
            for pc in find_challenges(fbody):
                if pc['type'] == 'predict' and pc['id']:
                    v = re.search(r'data-var="([\w-]+)"', pc['attrs'])
                    written |= {v.group(1) if v else 'predicted', (v.group(1) + 'Right' if v else 'predictRight')}
            for rid in re.findall(r'data-reveal="([^"]*)"', fattrs):
                for pc in find_challenges(src):
                    if pc['type'] == 'predict' and pc['id'] == rid:
                        v = re.search(r'data-var="([\w-]+)"', pc['attrs'])
                        written |= {v.group(1) if v else 'predicted', (v.group(1) + 'Right' if v else 'predictRight')}
            for gc in find_challenges(fbody):
                if gc['type'] != 'goal':
                    continue
                g = re.search(r'data-goal="([^"]*)"', gc['attrs'])
                sv = re.search(r'data-solve="([^"]*)"', gc['attrs'])
                for v in sorted(expr_vars(g.group(1)) if g else set()):
                    if v not in written:
                        w(f'#{sid}: goal "{gc["id"] or ""}" uses "{v}" but no control or data-state sets it (typo? a variable your own script writes: give it an initial value in data-state)')
                for pair in (sv.group(1).split(';') if sv else []):
                    v = pair.split('=')[0].strip()
                    if v and v not in written:
                        w(f'#{sid}: goal "{gc["id"] or ""}" data-solve sets "{v}" but nothing in the figure uses or declares it (typo?)')
            read_ = set()
            for e in re.findall(r'data-when="([^"]+)"', fbody):
                read_ |= expr_vars(e)
            for rules in re.findall(r'data-cls="([^"]+)"', fbody):
                for rule in rules.split(';'):
                    if ':' in rule:
                        read_ |= expr_vars(rule.split(':', 1)[1])
            for v in sorted(read_ - written):
                w(f'#{sid}: figure reacts to "{v}" but no control sets it (typo?)')
            if not written and 'data-static' not in fattrs:
                w(f'#{sid}: figure has no control. If it is a plain chart, mark it data-static')
        ncards = len(re.findall(r'class="card"', body))
        if 'class="cards"' not in body:
            w(f'#{sid}: no recall cards')
        elif not 2 <= ncards <= 5:
            w(f'#{sid}: {ncards} recall cards; aim for 2 to 5 per section')
        for q in re.findall(r'<p class="q">(.*?)</p>', body, flags=re.S):
            text = re.sub(r'<[^>]+>', '', q).strip()
            if re.search(r'(嗎|是否|對不對|是不是)[？?]?$', text) or re.match(r'(是否|有沒有)', text):
                w(f'#{sid}: card reads as yes/no ("{text[:24]}…"). Ask for the thing itself, or the reason')
            if len(text) > 90:
                w(f'#{sid}: card question is long ({len(text)} chars). One idea per card')
        if len(re.findall(r'class="q"', body)) != len(re.findall(r'class="a"', body)):
            w(f'#{sid}: some card is missing its .q or .a')
    seen = {}
    for c in parse_cards(src):
        label = plain(c['q'])[:20]
        if c['data_id'] is None:
            w(f'#{c["sid"]}: card "{label}…" has no data-id (needed for review records to survive edits)')
            continue
        if not re.fullmatch(r'[a-z0-9-]+', c['data_id']):
            w(f'#{c["sid"]}: card "{label}…" has data-id "{c["data_id"]}"; use only a-z, 0-9 and "-"')
        seen.setdefault(c['data_id'], []).append(c['sid'])
    for cid, where in seen.items():
        if len(where) > 1:
            w(f'duplicate data-id "{cid}" on {len(where)} cards ({", ".join("#" + x for x in where)})')
    for m in re.finditer(r'<div\b([^>]*\bclass="[^"]*\bcanvas\b[^"]*"[^>]*)>', src):
        cattrs, cbody = m.group(1), div_body(src, m.end())
        if not re.search(r'(?:aria-label|data-label)="[^"]+"', cattrs):
            w('a .canvas has no aria-label (screen readers and the focus ring need a name for the diagram)')
        if not cbody.strip():
            w('an empty .canvas')
        for sv in re.finditer(r'<svg\b([^>]*)>', cbody):
            a = sv.group(1)
            if 'viewBox' not in a:
                w('a .canvas contains an <svg> without viewBox: it cannot be scaled')
            elif not (re.search(r'\swidth="\d', a) and re.search(r'\sheight="\d', a)) and 'data-w' not in cattrs:
                w('a .canvas contains an <svg> without width and height attributes: give it its natural size (or put data-w on the .canvas)')
    for m in re.finditer(r'<table\b[^>]*>(.*?)</table>', src, flags=re.S):
        tbody = m.group(1)
        if not re.search(r'<thead\b', tbody) and not re.match(r'\s*(?:<tbody>\s*)?<tr>\s*<th\b', tbody):
            w('a <table> has no header row (<thead>, or a first row of <th>): its cells cannot be labelled on a narrow screen, so it scrolls sideways instead')
    chs = lint_challenges(src, w)
    for c in chs:
        if c['type'] == 'goal' and not any(f.start() <= c['pos'] < f.end() for f in re.finditer(r'<figure\b[^>]*class="fig"[^>]*>.*?</figure>', src, flags=re.S)):
            w(f'{"#" + c["sid"] + ": " if c["sid"] else ""}goal "{c["id"] or ""}" is not inside a .fig: it reads the figure state')
    for kind, where in kinds.items():
        if len(where) > 1:
            w(f'figure kind "{kind}" is used in {", ".join("#" + x for x in where)}. Each section should get a different kind of interaction')
    for ref in re.findall(r'data-ref="#([^"]+)"', src) + re.findall(r'href="#([^"]+)"', src):
        if ref not in ids:
            w(f'link target #{ref} does not exist')
    if re.search(r'#[0-9A-Fa-f]{6}\b', re.sub(r'<script.*?</script>', '', src, flags=re.S)):
        w('hard-coded color found. Use the tokens (var(--amber) and friends) so dark mode keeps working')
    return warns, toc


# Runs in <head>, before first paint: the reader's text-size level (so the page does not jump when kit.js starts) and their
# default font size as --ux (so a bigger browser or system text setting is respected). kit.js keeps --ux up to date.
EARLY = ("(function(){try{var d=document.documentElement,f=JSON.parse(localStorage.getItem('xp:pref:fs'));"
         "if(f==='s'||f==='m'||f==='l')d.setAttribute('data-fs',f)}catch(e){}"
         "try{var p=parseFloat(getComputedStyle(document.documentElement).fontSize);"
         "if(p>0)document.documentElement.style.setProperty('--ux',Math.max(.75,Math.min(2,p/16)).toFixed(3))}catch(e){}})();")

SUN = ('<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round">'
       '<circle cx="8" cy="8" r="3"/><path d="M8 1.5v1.6M8 12.9v1.6M1.5 8h1.6M12.9 8h1.6M3.4 3.4l1.1 1.1M11.5 11.5l1.1 1.1M3.4 12.6l1.1-1.1M11.5 4.5l1.1-1.1"/></svg>')


def build_manifest(body, meta, doc_id, prev_path):
    old, extra = {}, {}
    if os.path.exists(prev_path):
        try:
            with open(prev_path, encoding='utf-8') as f:
                prev_doc = json.load(f)
            for c in prev_doc.get('cards', []):
                old[c.get('id')] = {v.get('id'): v for v in c.get('variants', []) if isinstance(v, dict)}
            # top-level keys other scripts added (e.g. cardImage from render_cards.py) survive a rebuild
            extra = {k: x for k, x in prev_doc.items() if k not in ('schema', 'id', 'title', 'source', 'builtAt', 'cards')}
        except (ValueError, AttributeError):
            pass
    cards = []
    for c in parse_cards(body):
        if not c['data_id'] or not c['sid']:
            continue
        cid = f'{doc_id}:{c["data_id"]}'
        # contentHash covers the card's HTML: when it changes, fields other scripts derived from the old
        # content (images, sizes) are dropped instead of kept stale. Rerun render_cards.py to restore them.
        h = hashlib.sha256((c['q'] + '\x00' + c['a']).encode('utf-8')).hexdigest()[:16]
        v = {'id': 'v1', 'qText': plain(c['q']), 'aText': plain(c['a']), 'contentHash': h}
        prev = old.get(cid, {}).get('v1', {})
        if prev.get('contentHash') == h:
            v = {**v, **{k: x for k, x in prev.items() if k not in v}}
        cards.append({'id': cid, 'section': c['sid'], 'sectionTitle': c['sectionTitle'], 'ref': c['ref'], 'variants': [v]})
    return {
        'schema': 1, 'id': doc_id, 'title': meta.get('title', ''), 'source': meta.get('meta', ''),
        'builtAt': datetime.datetime.now(datetime.timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ'),
        **extra,
        'cards': cards,
    }


def main():
    args = sys.argv[1:]
    pkg_dir = None
    if '--package' in args:
        i = args.index('--package')
        if i + 1 >= len(args):
            sys.exit(__doc__)
        pkg_dir = args[i + 1]
        del args[i:i + 2]
    if len(args) != 2:
        sys.exit(__doc__)
    src_path, out_path = args
    with open(src_path, encoding='utf-8') as f:
        src = f.read()
    meta, body = front_matter(src)
    warns, toc = lint(body, meta)
    esc = html.escape
    doc_id = meta.get('id') or re.sub(r'\W+', '-', os.path.splitext(os.path.basename(out_path))[0])
    if pkg_dir and not re.fullmatch(r"[\w-][\w.-]*", doc_id):
        sys.exit("Use a simple article id without path separators")
    lang = meta.get('lang', 'zh-Hant')
    head = ['<header class="head">']
    if meta.get('kicker'):
        head.append(f'<p class="kicker">{esc(meta["kicker"])}</p>')
    head.append(f'<h1>{esc(meta.get("title", "Untitled"))}</h1>')
    if meta.get('lede'):
        head.append(f'<p class="lede">{esc(meta["lede"])}</p>')
    if meta.get('meta'):
        head.append(f'<p class="meta">{esc(meta["meta"])}</p>')
    head.append('</header>')
    nav = ''.join(f'<a href="#{sid}">{esc(t)}</a>' for sid, t in toc)
    has_cards = 'class="cards"' in body
    has_chal = bool(find_challenges(body))
    if has_cards or has_chal:
        nav += '<a href="#review">總複習</a>'
    intro = ('你在每段「確認理解」的作答會彙整在這裡。這不是考試：目的是找出你以為懂了、其實還講不出來的地方。' if has_cards
             else '你在每段挑戰的紀錄會彙整在這裡。這不是考試：目的是看你哪些是自己動手找到的、哪些看了解答。')
    review = (f'<section class="sec" id="review"><h2>總複習</h2><p>{intro}</p>'
              '<div id="review-body"></div></section>') if (has_cards or has_chal) else ''
    foot = f'<footer class="foot">{esc(meta["foot"])}</footer>' if meta.get('foot') else ''
    page = f'''<!DOCTYPE html>
<html lang="{esc(lang)}" data-doc="{esc(doc_id)}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>{esc(meta.get("title", "Untitled"))}</title>
<script>{EARLY}</script>
<style>
{read("fonts.css")}
{read("base.css")}
</style>
</head>
<body>
<div class="read-bar"><i></i></div>
<div class="page-tools"><button class="fs-btn" type="button" aria-label="字級：中，點一下切換"><b>Aa</b><small>中</small></button><button class="theme-btn" type="button" aria-label="切換深色或淺色">{SUN}</button></div>
<nav class="toc" aria-label="目錄">{nav}</nav>
<main class="page">
{"".join(head)}
{body.strip()}
{review}
{foot}
</main>
<script>
{read("kit.js")}
</script>
</body>
</html>
'''
    with open(out_path, 'w', encoding='utf-8') as f:
        f.write(page)
    for x in warns:
        print('WARN ', x)
    print(f'{"OK   " if not warns else "DONE "} {out_path}  ({os.path.getsize(out_path) // 1024} KB, {len(toc)} sections, {len(warns)} warnings)')
    if pkg_dir:
        pkg = os.path.join(pkg_dir, doc_id)
        os.makedirs(pkg, exist_ok=True)
        shutil.copyfile(out_path, os.path.join(pkg, 'index.html'))
        mpath = os.path.join(pkg, 'manifest.json')
        manifest = build_manifest(body, meta, doc_id, mpath)
        with open(mpath, 'w', encoding='utf-8') as f:
            json.dump(manifest, f, ensure_ascii=False, indent=2)
            f.write('\n')
        print(f'PKG   {pkg}  ({len(manifest["cards"])} cards)')


if __name__ == '__main__':
    main()
