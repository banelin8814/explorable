# 原始檔格式與元件

## 原始檔骨架

原始檔是一段 HTML 片段，不含 `<html>`、`<head>`。`build.py` 會補上頁首、目錄、總複習、樣式與程式。

```html
<!-- explorable
title: 文章標題（一句話講出結論或問題）
kicker: 類型與日期，例如「科學筆記」
lede: 兩三句話：結論是什麼，這份文章怎麼讀
meta: 來源說明（選填）
id: 作答紀錄用的唯一代號（選填，預設用輸出檔名）
foot: 頁尾註記，例如不要外傳（選填）
-->

<script type="application/json" id="glossary">
{ "OIDC": "一句給這位讀者看的解釋。", "PITR": "…" }
</script>

<style> /* 這篇文章專用的樣式，只能用 token，不寫死顏色 */ </style>

<section class="sec" id="s1" data-title="目錄上顯示的短標題">
  <h2><span class="n">01</span>這一段的標題，寫成一句主張</h2>
  <p class="ask">這一段要回答：……？</p>
  <p>正文。名詞第一次出現時寫 <i class="t">OIDC</i>。</p>

  <figure class="fig" data-kind="switch" data-state="mode=now">
    <div class="fig-bar"><span class="name">圖的名字</span><span class="hint">操作提示</span></div>
    <div class="fig-body"> …控制項與圖… </div>
    <figcaption><span class="try">做什麼、注意哪裡。</span>你應該會發現什麼。</figcaption>
  </figure>

  <div class="cards">
    <div class="card" data-id="s1-why-x"><p class="q">問題</p><div class="a">答案</div></div>
    <div class="card" data-id="s1-what-y" data-ref="#某個id"><p class="q">問題</p><div class="a">答案</div></div>
  </div>
</section>

<section class="sec" id="s9" data-title="附註" data-plain> …沒有圖與卡片的段落… </section>
```

規則：

- 每個 `section` 要有 `id` 與 `data-title`。除非標 `data-plain`，否則要有 `.ask`、至少一張 `.fig`、一組 `.cards`。
- `.fig` 要有 `data-kind`、`.fig-bar`、`.fig-body`，圖說裡要有 `.try`。純圖表沒有控制項時加 `data-static`。
- 正文欄寬 640px（約 40 個中文字），圖與寬表格最寬 900px（都是「本地 px」，會跟著字級一起放大，見「字級與版面」）。表格的兩種模式見「表格」。
- 名詞用 `<i class="t">詞</i>`，以文字本身去查名詞表；顯示文字和詞條不同時用 `data-k="詞條"`。每個詞每段只標第一次。名詞表裡沒用到的詞條 build 會警告。

## 狀態機制（所有互動的基礎）

每張 `.fig` 有一包狀態。**控制項寫入狀態，元素用 data 屬性宣告自己怎麼反應。** 多數互動不用寫 JavaScript。

### 寫入狀態

| 寫法 | 效果 |
|---|---|
| `<figure data-state="mode=now; t=30">` | 初始值 |
| `<div class="seg" data-var="mode"><button data-val="now">現在</button>…</div>` | 分段按鈕，單選 |
| `<button class="node" data-set="svc=cw">` | 點了就設值；可用在任何元素上，可一次設多個 `a=1; b=2` |
| `<button data-toggle="open">` | 切換真假 |
| `<input type="range" min="0" max="100" data-var="t">` | 滑桿 |
| `<input type="checkbox" data-var="w1">` | 勾選（值是 true／false） |
| `<ol class="steps" data-var="step"><li data-title="收訊息">…</li></ol>` | 逐步播放：自動產生上一步、下一步與數字鈕，值是 1 起算的步數 |
| `<figure data-persist="todo">` | 這張圖的狀態存進瀏覽器，重新整理後還在。只用在讀者真的要追蹤的清單 |

### 對狀態反應

| 寫法 | 效果 |
|---|---|
| `data-when="mode=prod"` | 條件成立才顯示 |
| `data-cls="bad: mode=prod; dim: step!=3"` | 條件成立時加上 class，可多條 |
| `data-out="t"` | 顯示變數值 |
| `data-out="count(w)"` | 名字以 `w` 開頭、值為真的變數有幾個 |
| `data-out="left(fix:2)"` | 2 減去上述數量 |
| `data-meter="c/10"` | 設定 `--p`（0 到 1），給 `.meter` 用 |
| `data-count=".it"` | 這張圖裡目前看得見的 `.it` 有幾個 |
| CSS `var(--v-t)` | 數值變數會同步成 CSS 變數，可用來定位，例如 `left: calc(var(--v-t) * 1%)` |

### 表達式

- `a=x`、`a!=x`；`a=x,y` 表示 a 是 x 或 y，`a!=x,y` 表示都不是。
- `t<60`、`t>=60`（數值比較）。
- `flag`、`!flag`（真假）。
- `&` 是且，`|` 是或，先算 `&`。例：`ph=all,B & ev=all,code`。
- 篩選器的「全部」就是把 `all` 寫進每個項目的條件裡，如上例。

build 會檢查：元素用到的變數，必須有控制項或 `data-state` 寫入，否則警告（通常是打錯字）。

### 需要算東西時

狀態每次改變，`.fig` 會發出 `fig:change` 事件，`detail` 是狀態物件。在原始檔裡寫一段 `<script>` 監聽它：

```html
<script>
document.querySelector('#s3 .fig').addEventListener('fig:change', function (e) {
  var s = e.detail;                       // 例如 { rate: "12", years: "5" }
  this.querySelector('.total').textContent = Math.round(1000 * Math.pow(1 + s.rate / 100, s.years));
});
</script>
```

要從程式改狀態：`explorable.fig('#s3 .fig').set({ rate: '8' })`（要在頁面載入完成後呼叫）。

## 畫圖用的積木

都是一般的 HTML 加 class，用 flex 與 grid 排版，窄的時候先換行；換行後還放不下的橫排（`.row` `.wire` `.pair` `.grid` `.lanes` `.ctl` `.seg`）會在自己的框內橫向捲動，邊緣有淡出提示。不要用絕對定位畫連線。
版面依「元件實際拿到的寬度」決定（CSS 容器查詢，容器是 `.sec`、`.fig`、`.tbl`），所以同一張圖放在電腦窄欄、窄版預覽框或手機裡，都會依它的寬度調整，不看視窗寬度。

| class | 用途 |
|---|---|
| `.row`、`.col`、`.grow` | 橫排、直排、撐滿。`.row.center` 垂直置中；`.row.stack` 在圖框窄於約 560px 時改成直排，箭頭自動轉向 |
| `.grid` 加 `style="--min: 140px"` | 自動換行的格子 |
| `.pair` | 左右兩欄，圖框窄於約 600px 時變一欄 |
| `.node` | 一個方塊。`<b>` 名稱、`<small>` 代號或短註記（等寬字）、`<span class="d">` 整句說明 |
| `.node` 的狀態 | `.on`／`.hot` 琥珀色強調、`.ok` 綠、`.bad` 紅、`.dim` 淡出。通常由 `data-cls` 切換 |
| `button.node` 或 `.node[data-set]` | 可點的方塊 |
| `.win` > `.win-bar` + `.win-body` | 小視窗外框，用來表示一個邊界（專案、環境、廠商）。色調：`.green` `.blue` `.amber` `.red` |
| `.zone` > `.zone-label` | 虛線區域，表示次一層的分組 |
| `.arr` | 節點之間的箭頭（放在 `.row` 裡）。`.arr.v` 朝下；`.hot`、`.bad` 換色 |
| `.verdict` 加 `.ok` `.warn` `.bad` | 一行結論：`<b>標籤</b><span>說明</span>`。配 `data-when` 就是「選了什麼就顯示什麼」。欄寬放不下標籤加約 14 字說明時，說明自動換到標籤下一行 |
| `.lanes` > `.lane` > `.lane-title` | 分欄 |
| `details.item` > `summary`(`.id` `.ttl`) + `.body` | 可展開的項目，看板用 |
| `dl.kv` > `dt` `dd` | 欄位名與內容對照，用在步驟細節與項目內文 |
| `.pill` 加 `.green` `.blue` `.amber` `.red` | 小標籤，例如證據來源 |
| `.bars` > `.bar` | 橫條圖：`<div class="bar red" style="--v: 2; --max: 9"><span>高</span><i></i><em>2</em></div>`。標籤放不進欄（`--label`，預設 88px）或圖框太窄時，標籤自動移到長條上方；數值不換行 |
| `.meter` > `<i>` | 進度條，配 `data-meter` |
| `label.check` | 勾選項目 |
| `.ctl`、`.lbl`、`.seg`、`.btn` | 控制列、標籤、分段按鈕、一般按鈕 |
| `.note` | 正文裡的補充框 |

### 間距：兩條框線不能貼在一起

區塊照順序往下放，間距交給樣式。在 `.sec`、`.fig-body`、`.win-body`、`.zone`、`.lane`、`details.item > .body`、`ol.steps > li` 與它們裡面沒有 class 的 `<div>` 中，**kit 的元件**（`.node`、`.win`、`.zone`、`.verdict`、`.grid`、`.row`、`.col`、`.pair`、`.lanes`、`.ctl`、`.seg`、`.kv`、`.bars`、`.meter`、`.note`、表格、`details`、`ol.steps`、`label.check`）只要上面有看得見的東西，就自動空 12px。被 `data-when` 藏起來的不算，所以幾個輪流出現的 `.verdict` 不管哪個出現，都和上面的東西隔開。`.row`、`.col`、`.grid`、`.lanes`、`.pair` 這類 flex／grid 容器裡面不套用，它們用 `gap`。文章自己取名的元素不會被加間距（例如刻意用上框線分隔、連在一起的一串列），所以它們之間要不要空開由你決定。

- **不要用 `margin: 0`、`margin-top: 0` 或負邊距把兩個有框線的元件併在一起**，也不要在自己的格子把 `gap` 設成小於 8px。要表達「同一組」，就把它們放進 `.zone` 或 `.win`，不要讓框線相連。
- **自訂容器**（文章 `<style>` 裡自己取名的 class）不會自動得到間距。裡面有上下排的框，用 `display: flex; flex-direction: column; gap: 12px` 或 `display: grid; gap: 12px`。
- **自訂的有框元件**（徽章、標籤）連續換行排列時，行高要讓上下兩行的框至少隔 4px。
- 組裝後跑 `node scripts/check_layout.cjs <name>.html`：它會把每張圖的每個狀態都走一遍，回報相距不到 4px 的框線（上下、左右、或框貼著外框的內側）。

可用的顏色 token：`--ink` `--ink-2` `--ink-3` `--line` `--line-2` `--surface` `--canvas` `--amber` `--amber-ink` `--trim` `--trim-line`，以及 green、blue（`--bluegray`）、red、neutral 各一組 `-tint` `-line` `-ink`。

## 表格：兩種模式

`kit.js` 會把每個 `.sec` 裡的 `<table>` 包進 `<div class="tbl">`，依下面的規則挑模式（寫文章時只要寫一般的 `<table>`，有 `<thead>`）：

| 模式 | 判定 | 行為 |
|---|---|---|
| **stack**（預設，敘述型） | 沒有 `class="wide"`、沒有 `rowspan` 或 `colspan`、有表頭列、2 到 5 欄 | 夠寬時是一般表格；表格自己的寬度小於約 600px（兩欄是 380px）時，每一列變成一個區塊：第一格當標題，其餘每格前面帶欄位名稱（由表頭自動取得），不需要左右捲動 |
| **scroll**（數字或多欄對照） | `class="wide"`，或有 `rowspan`／`colspan`，或沒有表頭列，或超過 5 欄 | 維持表格形式：先讓文字欄換行，放不下才在表格框內橫向捲動；第一欄固定、右緣淡出提示；表格和圖一樣寬（`.wide`） |

兩種模式共通：字級跟著字級檔位放大；數字欄（欄內 75% 以上是數字、百分比、帶單位的數字）自動靠右並用等寬數字；含公式的儲存格不換行，不會被截斷（scroll 模式在框內捲動，stack 模式在區塊內捲動）。要強制某張表用 scroll 模式就加 `class="wide"`。

```html
<table>                                        <!-- 敘述型：窄時拆成區塊 -->
  <thead><tr><th>風險</th><th>為什麼會發生</th><th>怎麼驗收</th></tr></thead>
  <tbody><tr><td>漏接案件不會告警</td><td>…</td><td>…</td></tr></tbody>
</table>
<table class="wide">                          <!-- 數字、多欄：保持表格，框內捲動 -->
  <thead><tr><th>量子位元數</th><th>振幅個數</th><th>記憶體（GiB）</th><th>單次閘（ms）</th><th>出錯率</th><th>可行性</th></tr></thead>
  <tbody><tr><td>10</td><td>1,024</td><td>0.00002</td><td>0.01</td><td>0.1%</td><td>筆電</td></tr></tbody>
</table>
```

要一格說明對應好幾列時用 `rowspan` 沒問題（自動走 scroll 模式），但窄螢幕上讀起來不如把那段話移到表格外面的一句正文。表格沒有表頭列時 build 會警告。

長公式用 `.eq`（`\[ … \]`）：框的寬度不超過欄寬，太寬時只在框內橫向捲動，有淡出提示，不會讓整頁出現橫向捲軸。

## 可縮放的畫布（大張的圖）

架構圖、電路圖、流程圖這類「縮小到手機寬度就看不清」的圖，放進 `.canvas`。載入時自動縮放到整張圖剛好放進框裡（fit），讀者可以放大看細節、拖曳平移，或展開成全螢幕。

```html
<!-- inline SVG：一定要有 viewBox、width、height（自然大小），容器要有 aria-label -->
<div class="canvas" aria-label="四個量子位元的電路示意">
  <svg viewBox="0 0 420 150" width="420" height="150" role="img" aria-label="…">…</svg>
</div>

<!-- HTML 積木排成的寬版圖：用 data-w 指定設計寬度（px），高度自動；點擊與 data-set 照常有效 -->
<div class="canvas" data-w="820" aria-label="三層架構圖">
  <div class="row center" style="flex-wrap: nowrap"> <div class="win blue grow">…</div> <span class="arr"></span> … </div>
</div>
```

`.canvas` 可以直接放在正文，也可以放進 `.fig-body`（圖的狀態、`data-set`、`data-when` 照常作用）。行為：

- **fit：** 載入、旋轉、視窗縮放、字級切換、換頁顯示出來時重新量尺寸並 fit；讀者手動縮放過就保留（以框中心為準），按「回到全覽」才重設。框的高度依圖的長寬比決定，最高為視窗高度的 70%；小圖放大不超過 1.25 倍。縮放範圍是 fit 到 fit 的 5 倍，平移有邊界。
- **觸控：** 雙指捏合縮放（以兩指中點為中心）並平移；放大後單指拖曳平移；點兩下放大兩倍，再點兩下回到 fit。**沒放大時單指垂直滑動照常捲動頁面**（`touch-action: pan-x pan-y`，放大後才換成 `none`），所以不會被圖卡住。
- **滑鼠與觸控板：** Ctrl／⌘＋滾輪或觸控板捏合以游標為中心縮放；一般滾輪照常捲動頁面；按住拖曳平移；雙擊放大。
- **鍵盤：** 框可聚焦（有焦點外框），`+` `-` 縮放、方向鍵平移、`0` 回到全覽。
- **按鈕：** 框下方一列：放大、縮小、回到全覽、全螢幕展開（44px，有無障礙標籤）。全螢幕是蓋滿視窗的檢視，Esc 或右下角的鈕離開；手機上看大圖主要靠它（橫過來更大）。
- 文字用 transform 縮放，放大後仍是向量、保持清晰。列印時顯示完整的圖、不印按鈕。

寫法的注意事項：

- 畫布裡的圖是「一張圖」，不跟字級檔位放大（它自己會 fit）；所以字別畫得太小：SVG 文字在自然大小下至少 12px，手機 fit 之後會縮到約 0.8 倍。
- 寬度超過約 900px 的圖，手機上 fit 後文字會很小，那是正常的；要讓人讀得到就拆成兩張，或在圖說告訴讀者按全螢幕。
- 畫布裡的橫排、表格、長條圖不會再有自己的捲動框，內容以自然大小排好再整體縮放。HTML 積木圖要排成「橫排不換行」（`flex-wrap: nowrap` 或固定欄數的 grid），並用 `data-w` 指定寬度。
- 不要在畫布內容裡放 `position: fixed`，也不要在載入時量畫布內元素的尺寸（它們被縮放過）。程式要操作畫布：`explorable.canvas('#id')` 回傳 `{ fit, zoomIn, zoomOut, fullscreen, refresh, state }`。
- 用了 `.canvas` 但沒有 `aria-label`、SVG 沒有 `viewBox` 或自然大小時，build 會警告。

## 各種形式的最小範例

### 切換開關：路沒變，盡頭變了

```html
<figure class="fig" data-kind="switch" data-state="cred=trial">
  <div class="fig-bar"><span class="name">同一條路，換掉盡頭的東西</span><span class="hint">切換兩個狀態</span></div>
  <div class="fig-body">
    <div class="ctl"><div class="seg" data-var="cred">
      <button data-val="trial">現在</button><button data-val="prod">假設放進正式憑證</button></div></div>
    <div class="row center stack">
      <div class="node"><b>開發用 Mac</b></div>
      <span class="arr" data-cls="bad: cred=prod"></span>
      <div class="node" data-cls="bad: cred=prod"><b>資料庫</b>
        <small data-when="cred=trial">測試資料</small><small data-when="cred=prod">正式資料</small></div>
    </div>
    <div class="verdict ok" data-when="cred=trial"><b>可以繼續</b><span>碰得到的都是測試資料。</span></div>
    <div class="verdict bad" data-when="cred=prod"><b>阻擋</b><span>線沒變，盡頭換成真資料。</span></div>
  </div>
  <figcaption><span class="try">切過去，注意左邊完全沒動。</span>風險來自「只有一套」，不是新漏洞。</figcaption>
</figure>
```

### 逐步播放

舞台上的節點用 `data-cls="on: step=1,5; dim: step!=1,5"` 決定哪一步亮。步驟內容寫在 `ol.steps` 裡，一次只顯示一步。

```html
<div class="row"> <div class="node" data-cls="on: step=1; dim: step!=1"><b>收件匣</b></div> … </div>
<ol class="steps" data-var="step">
  <li data-title="收訊息"><b>收訊息</b><dl class="kv"><dt>服務</dt><dd>…</dd><dt>資料去向</dt><dd>…</dd></dl></li>
  <li data-title="排隊"><b>排隊處理</b>…</li>
</ol>
```

每一步用同一組欄位，讀者才能橫向比較。

### 可篩選看板

```html
<div class="ctl"><span class="lbl">時間點</span>
  <div class="seg" data-var="ph"><button data-val="all">全部</button><button data-val="A">A</button><button data-val="B">B</button></div></div>
<details class="item it" id="a1" data-when="ph=all,A">
  <summary><span class="id">A1</span><span class="ttl">漏接案件不會告警</span><span class="pill green">碼</span></summary>
  <div class="body"><dl class="kv"><dt>證據</dt><dd>…</dd><dt>驗收</dt><dd>…</dd></dl></div>
</details>
```

`fig-bar` 的 hint 可以放 `目前顯示 <span data-count=".it"></span> 項`。項目給 `id`，卡片的 `data-ref` 才指得回來。篩選到一項都不剩時，kit 會在最後一項後面自動顯示「這個組合沒有項目，換一個篩選看看。」；想用自己的句子，在圖裡放一個帶 `data-empty` 的元素（kit 就不加）。`summary` 在窄欄會把 `.pill` 換到第二行，標題不會被擠窄。

### 滑桿與門檻

```html
<input type="range" min="2" max="98" data-var="t">
<div class="verdict ok"   data-when="t<60">…</div>
<div class="verdict warn" data-when="t>=60 & t<76">…</div>
<div class="verdict"      data-when="t>=76">…</div>
```

要讓標記跟著滑桿移動，在文章的 `<style>` 裡寫 `left: calc(var(--v-t) * 1%)`。比例不是實測值時，圖說要寫明是示意。

### 假設勾選

```html
<label class="check"><input type="checkbox" data-var="fixA1"><span>假設 A1 修好了</span></label>
<div class="node" data-cls="bad: !fixA1; ok: fixA1"><b>Sheets 寫入失敗</b>
  <span class="d" data-when="!fixA1">告警寄不出去</span><span class="d" data-when="fixA1">會收到告警信</span></div>
<p>現在有 <b data-out="left(fix:2)"></b> 種故障沒有人知道。</p>
```

### 分欄、情境對照、連結對照

三者都是「點左邊，右邊反應」：可點的 `button.node` 用 `data-set="x=值" data-cls="on: x=值"`，被影響的節點用 `data-cls="hot: x=a,b; dim: x!=a,b"`，下方放一排 `data-when` 的 `.verdict` 顯示說明。差別在版面：分欄用 `.lanes`，其餘用左右兩欄。

### 進度清單

```html
<figure class="fig" data-kind="checklist" data-persist="todo">
  …<div class="meter" data-meter="c/10"><i></i></div>
  <label class="check"><input type="checkbox" data-var="c1"><span>完成的定義，寫成看得到的結果</span></label>
```

## 挑戰：目標、先猜再看、配對、排序

四種「有目標、立刻知道對不對」的積木，統稱挑戰。它們**補充**互動圖，不取代：圖讓讀者自由探索，挑戰讓讀者帶著問題去動手。全部用 HTML 屬性宣告，通常不用寫 JavaScript。

共通規則：

- 每個挑戰要有 `data-id`（小寫英文、數字、`-`，全檔唯一）。紀錄靠它對應；缺少、重複、格式不合時 build 會警告。
- 狀態有三種：**還沒做**、**自己達成**、**看了解答**。看了解答不算自己達成，兩者分開記；「再玩一次」（預測是「重新猜」）只重置畫面，不抹掉曾經達成的紀錄，重新整理後也停在重玩的畫面，不會跳回解答。永遠可以重試、可以看解答。
- 紀錄存在 `localStorage` 的 `xp:<文件 id>:ch`，格式 `{ "<data-id>": { "d": 自己達成的時間, "s": 看解答的時間, "v": 最後看到的畫面（d／s／p＝重玩中）, "c": 預測選項, "r": 預測是否正確 } }`。進度只看 `d`、`s`；載入時的畫面看 `v`（舊紀錄沒有 `v` 時照 `d`、`s`）。讀不到時照常可玩，只是不記得。
- 回饋句（放錯、放對、檢查結果）只寫在看得見的回饋列，它本身就是 `aria-live`，不要再用另一個朗讀區唸同一句，否則螢幕閱讀器會唸兩次。即時判定的「放錯」說明在下一次拿起項目或按 Esc 時清掉；手動檢查（`data-check="manual"`）的結果留到有東西移動為止。
- 每段在 `.ask` 下方自動出現一行安靜的進度（方塊，與卡片的圓點區分）；寬螢幕目錄與手機目錄面板上，段名右邊有同樣的方塊；總複習最後有「挑戰」區塊（自己達成／看了解答／還沒做、每項可跳回、「全部重玩」）。沒有挑戰的文章完全看不到這些。手機底部導覽列不顯示：那裡的空間要留給段落標題。
- 達成時有克制的動畫（外框短暫轉綠、勾號淡入），尊重 `prefers-reduced-motion`；有 `navigator.vibrate` 時輕震一下，沒有就算了。
- 列印時顯示題目、全部提示與解答，沒有按鈕與遮罩。不支援放在 `.canvas` 裡（build 會警告）。

### 1. 目標 `.goal`：操作圖去達成

放在 `.fig` 裡。`data-goal` 是對這張圖的狀態求值的表達式（語法同上），**成立並持續 600ms** 才算達成，所以滑桿只是路過不會誤判。

```html
<div class="goal" data-id="s2-fifty-fifty" data-goal="t>=44 & t<=46" data-solve="t=45">
  <p class="goal-q">把狀態調到量到 0 和 1 的機率各一半。</p>
  <p class="goal-fb" data-when="t>=40 & t<=50">很接近了，再微調一點。</p>   <!-- 選填：用 data-when 給具體回饋 -->
  <p class="hint">提示一：方向或觀察的角度。</p>
  <p class="hint">提示二：幾乎等於答案。</p>
  <div class="goal-win">達成後的說明：為什麼這就是答案。</div>
</div>
```

| 屬性或元素 | 作用 |
|---|---|
| `data-goal` | 達成條件。用到的變數必須有控制項或 `data-state` 寫入，否則 build 警告 |
| `data-hold="600"` | 要維持多少毫秒；`0` 是立即 |
| `data-solve="t=45"` | 「看解答」時把圖設成這個狀態。盡量寫；沒寫時（例如圖的狀態由你的 script 一步步算出）kit 會在解答說明最上面加一句「看解答不會替你操作上面的圖；照提示自己操作一次…」，`.goal-win` 裡不要再自己寫同樣的話 |
| `.hint` | 提示，按「給我提示」一次顯示一則；全部看完才出現「看解答」 |
| `.goal-win` | 達成（或看解答）後顯示的說明 |
| `data-manual` | 沒有 `data-goal`，由你的 script 呼叫 `explorable.challenge(id).achieve()` |

同一張圖可放多個 `.goal`，依序解鎖：完成（或看解答）第一個，才顯示第二個。「再玩一次」或看完解答後，圖若還停在目標上，要先移開再回來才算。

自訂互動（狀態由你的 script 算）：用 `explorable.fig(sel).set({ total: 12 })` 把算出的值寫進狀態，`data-goal` 就能引用；在 `data-state` 給它初始值（`data-state="total=0"`）build 才不會誤報。**在 `fig:change` 裡呼叫 `set` 前先確認值真的變了**，否則會無窮迴圈。判定太特殊時，直接 `explorable.challenge('id').achieve()`。

### 2. 先猜再看 `.predict`

在揭曉之前先要讀者選一個預測。被擋住的內容用 `data-reveal="<predict 的 data-id>"` 標記（任何元素，通常是後面那張 `.fig`）：選之前它是模糊的，蓋著「先猜猜看」，而且 `inert` 加 `aria-hidden`，鍵盤與輔助科技拿不到。

```html
<div class="predict" data-id="s5-hh" data-answer="b">
  <p class="predict-q">連做兩次 H，你覺得結果會怎樣？</p>
  <button data-opt="a">混得更亂</button>
  <button data-opt="b">回到原本的狀態</button>
  <button data-opt="c">變成另一個基底狀態</button>
  <div class="predict-after" data-for="a">為什麼這個直覺是錯的……</div>
  <div class="predict-after" data-for="b">沒錯，原因是……</div>
  <div class="predict-after">（其他選項的通用說明）</div>
</div>
<figure class="fig" data-reveal="s5-hh" …>…</figure>
```

- 選了就鎖定，標出「你的預測」與「正確答案」，顯示對應的 `.predict-after`（沒有該選項的就用沒寫 `data-for` 的那則），揭曉被擋住的內容。「重新猜」可以再選一次，內容不會再被擋住。
- `data-answer` 可省略：純粹請讀者表態，不標對錯。
- 選擇寫進被揭曉那張圖（或 predict 所在的圖）的狀態：`predicted=<選項>`、`predictRight=true|false`（沒有正確答案時是空字串）。圖裡用 `data-when="predicted=a,c"`、`data-when="predictRight=false"` 就能做出對應的反應，build 不會把這兩個變數當成打錯字。同一張圖有兩個 predict 時，其中一個加 `data-var="hh"`，變數就變成 `hh` 與 `hhRight`。

### 3. 配對 `.match`

```html
<div class="match" data-id="s7-first-column" data-check="instant">
  <p class="match-q">把每個閘配到它作用在 |0⟩ 上的結果。</p>
  <div class="chips">
    <button class="chip" data-key="x" data-label="X 閘" data-why="這個項目為什麼不屬於你放的那一格">X</button>
    …
  </div>
  <div class="slots">
    <div class="slot" data-accept="x" data-why-y="Y 放在這裡為什麼不對"><span class="slot-label">|1⟩</span></div>
    …
  </div>
  <p class="hint">選填的提示。</p>
  <div class="match-win">全部配對後的說明。</div>
</div>
```

- `.chip` 的 `data-key` 對 `.slot` 的 `data-accept`（可寫多個，空白或逗號分隔，一格可接受多個項目；`data-cap` 可改容量）。項目可以比格子多，多出來的是干擾項：哪一格都不收。
- 放錯的說明依序用：格子的 `data-why-<項目 key>`、項目的 `data-why`、通用訊息。`data-ok` 是放對時的說明（選填）。`data-label`（項目與格子都可以寫）是朗讀與訊息用的短名字，內容有公式時請寫。
- 預設放下就判定（對：固定轉綠；錯：彈回並說明）。`data-check="manual"`：全部放完按「檢查」，放錯的標紅並列出原因，仍可移動。
- 項目請寫在 `.chips` 裡，**順序就是呈現順序，不會隨機**。

### 4. 排序 `ol.order`

```html
<p class="order-q">把一次量子計算的三步排成正確的順序。</p>
<ol class="order" data-id="s10-steps" data-check="manual">
  <li data-pos="2" data-why="這一項為什麼不在你放的位置">套用一連串閘</li>
  <li data-pos="3" data-why="…">量測</li>
  <li data-pos="1" data-why="…">從計算基底狀態開始</li>
</ol>
<p class="hint">選填的提示。</p>
<div class="order-win">說明。</div>
```

- `data-pos` 是正確位置（1 起算）。項目**照原始碼的順序顯示**，不隨機；build 會檢查原始順序不是正確答案。
- `.order-q`（緊接在前）、`.hint` 與 `.order-win`（緊接在後）會被收進同一個框。
- 預設放下就判定：放到正確位置就固定轉綠，否則彈回並顯示 `data-why`。排序通常比較適合 `data-check="manual"`：全部排好按「檢查順序」，位置對的標綠、不對的標紅並列出各自的 `data-why`。

### 配對與排序的操作（三種都有）

| 方式 | 做法 |
|---|---|
| 拖曳 | 滑鼠按住拖。觸控：**長按約 200ms** 拿起，或**水平移動超過約 10px** 立刻拖；垂直滑動仍是捲頁面。拿起後鎖住頁面捲動，靠近螢幕上下緣時自動捲動。拖的是項目本身（不是複製品）。 |
| 點選再點選 | 點項目（選中，其他可放的位置出現「點這裡放下」），再點目標位置。手機上的主要方式。再點一次選中的項目取消。 |
| 鍵盤 | Tab 到項目，Enter 或空白鍵抓起；配對用方向鍵選目標格、排序用上下鍵移動，再按 Enter 放下，Esc 取消。每一步都有 `aria-live` 朗讀。 |

### 程式介面

```js
explorable.challenges()            // [{ id, section, sectionTitle, type, status, title }]，type: goal|predict|match|order，status: todo|done|solved
explorable.challenge('s2-fifty-fifty').status()    // 'todo' | 'done' | 'solved'
explorable.challenge('id').achieve()               // 宣告達成（goal；其他型態回傳 false）
explorable.challenge('id').solve()                 // 看解答
explorable.challenge('id').reset()                 // 再玩一次（保留紀錄）
explorable.resetChallenges()                       // 全部重玩（清除紀錄）
document.addEventListener('challenge:change', function (e) { e.detail })   // { id, type, section, status, previous }
```

### 什麼時候用、什麼時候不用

- **有一個讀者常有的錯誤直覺** → 先猜再看。猜錯的那一刻，後面的圖才有東西可看。
- **答案可以靠剛學的東西、自己動手找到** → 目標。目標要在圖裡找得到，且不能靠記憶。
- **要記住對應關係或順序** → 配對、排序。每一項要能從文章推得出來，不是考死記。
- 不要用在：卡片該問的東西（定義、列舉）；純粹考記憶的選擇題；讀者動了也沒有新發現的地方；已經每段都有圖時再硬塞一個。整篇 3 到 6 個就夠。

## 卡片與總複習

- `.cards` 放在段尾。build 後會變成一次顯示一題：看題目、按「想好了，看答案」、自評「記得」或「沒記住」。
- `data-ref` 可以寫在 `.cards` 上（整組的預設）或單張 `.card` 上，值是 `#id`。沒寫就指回該段開頭。
- 作答存在瀏覽器裡，以 front matter 的 `id` 區分文件。總複習段落由 build 自動加在最後。
- 寬螢幕左側目錄會用圓點顯示每段的作答狀態。
- 每張 `.card` 要有固定的 `data-id`，只能用小寫英文、數字與 `-`（例如 `s2-state-object`），全檔不可重複。作答紀錄靠它對應；有了它，中間插入、刪除或重排卡片，紀錄才不會錯位。改題目文字不用改 id，換成另一個問題才換。缺少、重複或格式不合時 build 會警告。

## 字級與版面（自動，所有裝置）

### 字級「Aa」小／中／大

- **所有寬度都有。** 寬螢幕的字級鈕在右上角（`.theme-btn` 旁邊），手機版面的在底部導覽列。兩處共用同一個偏好（`localStorage` 的 `xp:pref:fs`，所有文章共用），換檔後畫面停在原來讀到的地方。
- **目標值（預設「中」）：** 寬螢幕正文小 16／中 18／大 20px；手機版面正文 18／20／22px。圖內文字：手機 15／16／17px 以上（宣告 12px 的字），寬螢幕中檔 14px 以上；等寬小標籤（宣告 11px）手機 13px 以上、寬螢幕中檔 13px。標題、導言、卡片、圖說、表格同比例放大。
- **實作：** `html[data-fs]` 選檔位，`--z`（正文）與 `--zf`（圖內）是檔位係數乘上 `--ux`；`.page` 與 `.fig` 用 CSS `zoom` 套用，所以文章自己 `<style>` 裡寫死的 px、SVG、固定寬度的方塊都會跟著放大，既有文章不用改。`zoom` 之後的長度是「本地 px」：`--measure`（640px = 40 個中文字）、`--wide`（900px）與所有容器查詢的門檻，在三個檔位下都是同樣的數字，只是實際畫面上等比放大；字放大就等於換到一個更窄、更清晰的螢幕，版面自己會換行或拆成區塊。
- **尊重使用者的預設字級：** 根元素字級不寫死，`build.py` 放進 `<head>` 的小腳本在畫面出現前量出使用者的預設字級（瀏覽器設定或系統「較大文字」）除以 16，存成 `--ux` 並乘進 `--z`／`--zf`；`kit.js` 在視窗改變與頁面回到前景時重新量。沒有 JS 時退回 `--ux: 1`。
- 不在 `zoom` 裡的東西（`body`、右上角工具、目錄欄、底部導覽列、名詞浮動提示、可縮放畫布）自己處理：浮動提示與目錄欄乘 `--ux`，畫布抵消 `zoom` 以便用真實像素算手勢。

### 兩種版面與斷點

| 視窗 | 版面 | 為什麼 |
|---|---|---|
| 寬 ≤ 720px，或高 ≤ 480px 且寬 ≤ 1024px | **分頁版面**（一次一段，底部導覽列） | 手機直向、橫向手機、窄版預覽框（約 720 以下）、縮成半邊的視窗（≤ 720）：一欄在「中」檔只剩約 270–580 本地 px，連續捲動沒有導覽，圖也塞不下，分段加導覽列最好用。橫向手機高度很矮，所以也算在內，轉向時段落位置不丟 |
| 其餘 | **連續捲動** | iPad 直向（768–834）在「中」檔剛好是一欄 640 本地 px（40 字），圖放得下，沒有必要分頁；半邊視窗 721–900 同理。視窗夠寬（約 1370px 以上，隨字級變動）時左側出現目錄欄 |

兩種版面互相切換（視窗拉寬拉窄、旋轉）時，互動圖狀態與卡片進度都保留（DOM 不動），分頁版面記得讀到哪一段。

### 分頁版面（`html.paged`）

寬螢幕完全是連續捲動；窄的時候（`base.css` 的 `html.paged` 區塊與 `kit.js` 的 `Pager()`，條件是上表的媒體查詢，兩處要一致）會變成：

- **一次一個段落。** 其他段落只是 `display: none`，DOM 不動，所以圖的狀態與卡片進度切換後都還在。`.head` 跟第一段同一頁，build 自動加的「總複習」自成最後一頁，`.foot` 在最後一頁。
- **底部導覽列：** 「‹」、中間「3 / 14 · 短標題」（點一下開目錄）、「Aa」、「›」（兩個箭頭只顯示符號）。目錄是從底部升起的清單，標出目前段落，並沿用卡片作答狀態圓點。每段最後（卡片之後）還有一顆「下一段：〈下一段的短標題〉」，不論卡片有沒有答完都一樣。換頁後回到頁首。不做左右滑動換頁；沒有焦點在輸入元件或可縮放畫布上時，左右方向鍵可換頁。橫向手機（高度很矮）的導覽列縮成 44px。
- **網址與位置：** 目前段落寫進網址 hash（`#s3`，用 `replaceState`，不增加瀏覽紀錄）；每篇文章的段落與捲動位置存在 `xp:<id>:pos`，網址沒有 hash 時回到那裡。`<a href="#id">`、卡片的 `data-ref`／`data-jump`、總複習的「回去重讀」、載入時網址上的 `#id`，目標在別段時都會先換頁再捲過去並閃一下。讀不到 `localStorage` 時照常運作，只是不記得。
- 這些都是 `kit.js` 另外加的元素，不在 `.page` 裡；`render_cards.py` 與列印不受影響（列印時整篇照常印出，不放大）。

### 寫文章時的自適應注意事項

- **`data-title` 要短**（約 8 個中文字內）。它會出現在導覽列（單行，太長會被截成「…」）、目錄與「下一段：…」按鈕。每個 `section` 都要有 `id`，hash 與目錄靠它。
- **圖在窄的容器裡要能用。** 手機（375px 寬、字級「大」）下圖的有效排版寬度只剩約 260 本地 px。用 `flex-wrap`、`grid` 的 `auto-fit` 讓東西能換行，不要寫死寬度又加 `white-space: nowrap`；真的放不下的橫列會在自己的框裡捲動，但那是安全網，不是設計。
- **自訂樣式的字級照寫 px，不要改成 rem、不要用 vw。** 圖內文字宣告不要小於 12px（等寬的小標籤不小於 11px）：放大後才會達到上面的目標值。要依寬度換排版，寫容器查詢 `@container (max-width: 480px) { … }`（本地 px，最近的容器是 `.fig` 或 `.sec`），不要寫 `@media (max-width)`；媒體查詢看的是視窗，不是這張圖拿到的寬度。
- **自己的格子用 `minmax(0, 1fr)`、`min-width: 0`、`overflow-wrap: anywhere`**，避免長字串或內容把 grid／flex 撐破；用 `repeat(auto-fit, minmax(min(200px, 100%), 1fr))` 而不是 `minmax(200px, 1fr)`。圖與 SVG 加 `max-width: 100%`（SVG 要有 `viewBox`）。
- **自訂 `<script>` 不要在載入時量尺寸**（`offsetWidth`、`getBoundingClientRect()`、依寬度畫 canvas）：沒顯示的段落量出來是 0。要畫就等 `fig:change`，或畫成可縮放的 SVG。依指標位置的互動請用比例（`(e.clientX - r.left) / r.width`），不要用固定 px。要從程式跳到別段，用 `location.hash = '#id'` 或 `<a href="#id">.click()`，不要自己呼叫 `scrollIntoView()`。
- **視窗單位（`vw`、`vh`、`dvh`）在 `zoom` 裡會被乘上放大倍數**，自訂樣式盡量不用；要用就除以 `var(--z)`（正文）或 `var(--zf)`（圖內）。
- 不要在文章裡放 `position: fixed` 貼著底部的東西，會跟導覽列重疊；`position: fixed` 放在 `.sec`、`.fig`（它們是容器）裡面也會以容器為準，不是以視窗為準。
- 點擊目標至少 44px：手指為主要輸入（`pointer: coarse`）或分頁版面時，`base.css` 替 `.seg button`、`.btn`、`button.node`、`[data-set]`、`[data-toggle]`、步驟鈕、`label.check`、滑桿、卡片按鈕做了；自己做的可點元素請加 `min-height: var(--tap)`（`--tap` 是「真實的 44px」換算到本地 px，滑鼠為主的裝置是 0）。`:hover` 效果請包在 `@media (hover: hover)` 裡。
- 寬公式放在 `.eq`；表格、長條圖、橫排、畫布的行為見上面各節。

## 輸出文章包（`--package`）

```
python3 build.py article.src.html out.html --package <dir>
```

照常寫出 `out.html`，另外建立 `<dir>/<id>/`（`id` 是 front matter 的 `id`，沒寫就用輸出檔名）：

- `index.html`：與 `out.html` 相同的副本。
- `manifest.json`：文件的 `id`、標題、來源（front matter 的 `meta`）、建置時間，以及依出現順序排列的卡片清單。卡片完整 ID 是 `<id>:<data-id>`，並附所在段落、`ref`（卡片自己的 `data-ref`，其次 `.cards` 的，再其次該段 `#id`）與題目、答案的純文字後備。沒有 `data-id` 的卡片不會列入。
- 重跑時，`manifest.json` 裡 variant 內不是 `id`、`qText`、`aText` 的欄位（例如圖片檔名與尺寸）會保留；`cards/` 資料夾不會被動到。

### 卡片圖片（`render_cards.py`）

```
python3 scripts/render_cards.py <dir>/<id>
```

Widget 放不了網頁與 MathML，所以用 Playwright 和 Chromium把每張卡的題目、答案各截成 320pt 寬、2 倍密度（640px）的 PNG，淺色與深色各一張，寫到 `cards/<key>.{q,a}.{light,dark}.png`。

- 同時更新 `manifest.json`：最上層 `cardImage`（`widthPt`、`scale`、兩色 `bg`），每張卡 `variants[0]` 的 `qImage`／`aImage`（`light`、`dark`、`hPt`）與 `widget`（題 ≤ 150pt 且答 ≤ 220pt 才為 true，門檻是腳本開頭常數）；公式太寬被等比縮小時加 `shrunk: true`。
- 圖片內距為 0，留白由 App 決定。可重跑；舊 PNG 會保留，公開時請使用全新的輸出目錄。
- 先 `build.py --package` 再跑本腳本。找不到 Playwright、`index.html` 或 `manifest.json` 時以非零狀態結束。
