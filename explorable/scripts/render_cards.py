#!/usr/bin/env python3
"""把文章包裡每張回想卡片的題目與答案截成 PNG（淺色、深色各一張），並把圖片資訊寫回 manifest.json。

用法：python3 render_cards.py <package_dir>
<package_dir> 含 index.html 與 manifest.json。圖片輸出到 <package_dir>/cards/。
需要 Node.js、Playwright 和 Chromium。
"""
import json
import os
import re
import subprocess
import sys

# ---- 可調整的常數 ----
STAGE_WIDTH = 320          # 截圖舞台寬度（CSS px，即 manifest 的 widthPt）
SCALE = 2                  # 像素密度
Q_SIZE, Q_LINE = 15, 1.5   # 題目字級、行高
A_SIZE, A_LINE = 14, 1.55  # 答案字級、行高
WIDGET_MAX_Q = 150         # 題目高度（pt）上限，<= 才可放 Widget
WIDGET_MAX_A = 220         # 答案高度（pt）上限
THEMES = ("light", "dark")

# 在頁面上建立舞台並提供 __fill(key, part)：填入內容、必要時等比縮小、回傳 JSON 字串。
SETUP_JS = r"""(() => {
  var st = document.createElement('style');
  st.textContent = 'body > *:not(#__stage){display:none !important}'
    + 'html,body{margin:0 !important;padding:0 !important;min-height:0 !important}'
    + '#__stage{position:absolute;left:0;top:0;width:%(W)dpx;padding:0;margin:0;overflow:hidden;background:var(--surface);color:var(--ink);font-family:var(--font-ui);z-index:2147483647}'
    + '#__stage .__in{width:%(W)dpx;transform-origin:0 0}'
    + '#__stage .__c{max-width:none;margin:0}'
    + '#__stage .__c p{margin:0 0 10px;max-width:none}'
    + '#__stage .__c p:last-child{margin-bottom:0}'
    + '#__stage .__c.q{font-size:%(QS)spx;font-weight:600;line-height:%(QL)s}'
    + '#__stage .__c.a{font-size:%(AS)spx;line-height:%(AL)s}'
    + '#__stage .eq{overflow:visible}';
  document.head.appendChild(st);
  var stage = document.createElement('div'); stage.id = '__stage';
  document.body.appendChild(stage);
  window.__cards = explorable.cards();
  window.__fill = function (key, part) {
    var c = window.__cards.filter(function (x) { return x.key === key; })[0];
    if (!c) return JSON.stringify({ err: 'nocard' });
    stage.style.height = 'auto';
    stage.innerHTML = '<div class="__in"><div class="__c ' + part + '">' + c[part] + '</div></div>';
    var inn = stage.firstChild, W = %(W)d, shrunk = false, f = 1;
    function extent() {  // 內容實際右緣（視窗座標，已含縮放）
      var r = 0, els = inn.querySelectorAll('*');
      for (var j = 0; j < els.length; j++) r = Math.max(r, els[j].getBoundingClientRect().right);
      var rg = document.createRange(); rg.selectNodeContents(inn);
      return Math.max(r, rg.getBoundingClientRect().right);
    }
    for (var i = 0; i < 6; i++) {
      var ext = extent();
      if (ext <= W + 0.5) break;
      f = f * (W / ext) * 0.995;
      shrunk = true;
      inn.style.width = (W / f) + 'px';
      inn.style.zoom = f;
    }
    var h = Math.ceil(inn.getBoundingClientRect().height - 0.01);
    stage.style.height = h + 'px';
    return JSON.stringify({ h: h, shrunk: shrunk, f: f });
  };
  return 'ok';
})()""" % {"W": STAGE_WIDTH, "QS": Q_SIZE, "QL": Q_LINE, "AS": A_SIZE, "AL": A_LINE}


def die(msg):
    print("錯誤：" + msg, file=sys.stderr)
    sys.exit(1)


def png_size(path):
    with open(path, "rb") as f:
        head = f.read(24)
    return int.from_bytes(head[16:20], "big"), int.from_bytes(head[20:24], "big")


def main():
    if len(sys.argv) != 2:
        die("用法：python3 render_cards.py <package_dir>")
    pkg = os.path.abspath(sys.argv[1])
    index = os.path.join(pkg, "index.html")
    mpath = os.path.join(pkg, "manifest.json")
    if not os.path.isfile(index):
        die("找不到 index.html：" + index)
    if not os.path.isfile(mpath):
        die("找不到 manifest.json：" + mpath)
    with open(mpath, encoding="utf-8") as f:
        manifest = json.load(f)

    todo = []
    for card in manifest["cards"]:
        key = card["id"].split(":", 1)[-1]
        if not re.fullmatch(r"[a-z0-9-]+", key):
            die("請使用小寫英數字及連字號作為卡片 ID")
        todo.append((key, card))
    out_dir = os.path.join(pkg, "cards")
    if os.path.islink(out_dir):
        die("cards 不能是符號連結")
    os.makedirs(out_dir, exist_ok=True)
    helper = os.path.join(os.path.dirname(os.path.abspath(__file__)), "capture.cjs")
    payload = dict(index=index, keys=[k for k, _ in todo], setup=SETUP_JS, scale=SCALE, themes=THEMES)
    result = subprocess.run(["node", helper], input=json.dumps(payload), stdout=subprocess.PIPE, text=True)
    if result.returncode:
        die("卡片截圖失敗")
    data = json.loads(result.stdout)
    bg = data["bg"]
    res = {(k, p, t): v for k, p, t, v in data["images"]}

    n_img = n_widget_false = n_shrunk = 0
    shrunk_list, nowidget = [], []
    for key, c in todo:
        var = c["variants"][0]
        hs = {}
        shrunk = False
        for part in ("q", "a"):
            hl, hd = res[(key, part, "light")]["h"], res[(key, part, "dark")]["h"]
            if hl != hd:
                print("警告：%s.%s 淺色高度 %d 與深色 %d 不同，取較大者" % (key, part, hl, hd))
            hs[part] = max(hl, hd)
            shrunk = shrunk or any(res[(key, part, t)]["shrunk"] for t in THEMES)
            for t in THEMES:
                w, h = png_size(os.path.join(out_dir, "%s.%s.%s.png" % (key, part, t)))
                n_img += 1
                if w != STAGE_WIDTH * SCALE or h != res[(key, part, t)]["h"] * SCALE:
                    print("警告：%s.%s.%s 圖片尺寸 %dx%d 與預期不符" % (key, part, t, w, h))
            var[part + "Image"] = {
                "light": "cards/%s.%s.light.png" % (key, part),
                "dark": "cards/%s.%s.dark.png" % (key, part),
                "hPt": hs[part],
            }
        if shrunk:
            var["shrunk"] = True
            n_shrunk += 1
            shrunk_list.append(key)
        else:
            var.pop("shrunk", None)
        widget = hs["q"] <= WIDGET_MAX_Q and hs["a"] <= WIDGET_MAX_A
        var["widget"] = widget
        if not widget:
            n_widget_false += 1
            nowidget.append((key, hs["q"], hs["a"]))

    card_image = {"widthPt": STAGE_WIDTH, "scale": SCALE, "bg": bg}
    new = {}
    for k, v in manifest.items():
        if k == "cardImage":
            continue
        if k == "cards":
            new["cardImage"] = card_image
        new[k] = v
    if "cardImage" not in new:
        new["cardImage"] = card_image
    with open(mpath, "w", encoding="utf-8") as f:
        json.dump(new, f, ensure_ascii=False, indent=2)
        f.write("\n")

    size = sum(os.path.getsize(os.path.join(out_dir, x)) for x in os.listdir(out_dir))
    print("完成：%d 張卡、%d 張圖、widget:false %d 張、shrunk %d 張、cards/ 共 %.2f MB"
          % (len(todo), n_img, n_widget_false, n_shrunk, size / 1048576))
    for k in shrunk_list:
        print("  shrunk：" + k)
    for k, q, a in nowidget:
        print("  widget:false：%s（題 %d、答 %d）" % (k, q, a))


if __name__ == "__main__":
    main()
