# Explorable

把長文、研究筆記或課程做成一份離線 HTML。讀者能操作圖表、先猜再看、翻卡自測，並在總複習重做沒記住的題目。內建繁體中文介面、深色模式與手機分頁。

![量子狀態向量互動圖預覽。角度為 53.13° 時，兩個分量的平方分別為 0.36 和 0.64。](docs/state-vector-3x.png)

*互動文章的靜態截圖。在原文中，拖動滑桿或選擇預設狀態，左側向量和右側比例條會同步改變。想親手操作？可以先[試跑平均數與中位數範例](#試跑範例)。*

## 安裝

Explorable 採用 [Agent Skills](https://agentskills.io/) 格式。只要 AI 工具能讀取專案檔案、執行 Python 3.10 以上版本，就能依照技能說明產生離線 HTML。

1. [下載 ZIP](https://github.com/banelin8814/explorable/archive/refs/heads/main.zip) 並解壓縮。找到內含 `SKILL.md`、`scripts/` 和 `assets/` 的 [explorable 資料夾](./explorable/)。
2. 依下表選一個位置，將**整個 explorable 資料夾**複製進去。目錄不存在時可自行建立，已有同名技能請先備份。
3. 重新載入工具或開啟新對話，試試下方的提示詞。

| AI 工具（點選查看官方說明） | 個人安裝，所有專案共用 | 只在目前專案使用 |
| --- | --- | --- |
| [Codex](https://developers.openai.com/codex/skills/) | `~/.agents/skills/` | `.agents/skills/` |
| [Cursor](https://cursor.com/docs/context/skills) | `~/.agents/skills/` | `.agents/skills/` |
| [Gemini CLI](https://geminicli.com/docs/cli/skills/) | `~/.agents/skills/` | `.agents/skills/` |
| [GitHub Copilot（VS Code 的 Copilot 模式）](https://code.visualstudio.com/docs/agents/reference/agent-skills-reference) | `~/.copilot/skills/` | `.github/skills/` |
| [Claude Code](https://code.claude.com/docs/en/skills) | `~/.claude/skills/` | `.claude/skills/` |

`~` 代表使用者家目錄，專案路徑從專案根目錄算起。若你在同一台電腦上使用 Codex、Cursor 和 Gemini CLI，只需放一份，確認檔案位置為 `~/.agents/skills/explorable/SKILL.md`。

### 試試這句提示詞

> 用 explorable 解釋平均數和中位數。讓我換掉最大的一筆數字，觀察兩者的變化，最後用兩張卡片考我。請產生可離線開啟的 HTML。

### 其他 AI 工具

如果工具不會自動載入技能，把 `explorable/` 放在工作區根目錄，直接指定說明檔。

> 請先讀取 `explorable/SKILL.md` 和 `explorable/references/components.md`，依照說明把我的筆記改寫成互動文章，再用 `explorable/scripts/build.py` 組裝成離線 HTML。

若工具只能聊天，請讓它依照你提供的技能說明與元件文件產生 `.src.html` 原始碼，再在本機依照下方指令組裝。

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
