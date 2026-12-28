# Explorable

把長文、研究筆記或課程做成一份離線 HTML。讀者能操作圖表、先猜再看、翻卡自測，並在總複習重做沒記住的題目。內建繁體中文介面、深色模式與手機分頁。

## 安裝

把整個 [explorable](explorable) 資料夾放進 Claude Code 的 `~/.claude/skills/`，或支援 SKILL.md 的工具所指定的技能目錄。已有同名技能時，請先備份。重新載入工具後可以這樣提問：

> 用 explorable 解釋平均數和中位數。讓我換掉最大的一筆數字，觀察兩者的變化，最後用兩張卡片考我。

## 試跑範例

只需 Python 3.10 以上。在 explorable 資料夾內執行下列指令，然後用瀏覽器開啟 demo.html。

```sh
python3 scripts/build.py examples/mean.src.html demo.html
```

動手改 [範例](explorable/examples/mean.src.html) 的問題或數字，再重新組裝。要設計自己的互動圖，可參考[元件說明](explorable/references/components.md)。

## 選用的版面檢查和卡片圖片

需要 Node.js 22 或以上。以下指令在 explorable 資料夾執行，前兩行會下載 Playwright 和瀏覽器。若已設定 XP_CHROME 指向 Chromium 執行檔，可略過第二行。

```sh
npm install --no-save --package-lock=false playwright
npx playwright install chromium
node scripts/check_layout.cjs demo.html
python3 scripts/build.py examples/mean.src.html demo.html --package export
python3 scripts/render_cards.py export/mean-median
```

圖片位於 export/mean-median/cards/。重新匯出會覆寫同名檔案，也可能保留舊圖片或欄位。分享時請使用新的輸出目錄。

## 隱私與字型

- 只處理可信任的 HTML。文章可包含 JavaScript。組裝工具不會自動清除個資或阻擋自訂程式碼。
- 內建元件使用瀏覽器 localStorage 保存作答、閱讀位置與偏好。不同文章請使用不同的中性 ID。分享 HTML 前請檢查原始碼和中繼資料。將原文交給 AI 工具時，資料處理方式依該工具而定。
- Inter 與 IBM Plex Mono 的 OFL 授權收錄於 [licenses](explorable/licenses) 和成品內嵌樣式中。

## 授權

Explorable 的程式碼與文件採用 [MIT License](LICENSE)，允許使用、修改、散布和商用。散布時請保留版權與授權聲明。內嵌字型另依各自的 SIL Open Font License 授權。
