# 素材與授權 Credits（美式換牌台灣麻將・好友連線版 v2）

所有素材皆為免費、可商用的授權；授權內容於 2026-12-04 從原始來源頁面確認。

| 用途 | 素材 / 工具 | 作者 | 授權 | 來源 |
|---|---|---|---|---|
| 麻將牌面（萬、筒、條、東南西北、中、發）與牌底 front.svg | riichi-mahjong-tiles（Regular 版 SVG） | FluffyStuff | **CC0 1.0 公眾領域**（repo LICENSE.md：「All assets are in the public domain」） | https://github.com/FluffyStuff/riichi-mahjong-tiles （commit 26e127b） |
| 花牌（春夏秋冬梅蘭竹菊）、台式白板（藍框） | 自製 SVG（tools-gen-flowers.js 產生） | 本專案 | 自有，可自由使用 | `public/assets/tiles/f0–f7.svg`、`t33.svg` |
| 玩家頭像（12 張） | DiceBear「Lorelei」風格，用 @dicebear/core 9.4 + @dicebear/collection 離線產生 | Lisa Wischofsky（原作）/ DiceBear | **CC0 1.0**（DiceBear 授權頁列在 CC0 1.0；SVG 內的 metadata 也標示 CC0） | https://www.dicebear.com/licenses/ 、https://www.dicebear.com/styles/lorelei/ |
| DiceBear 程式庫（只在產生頭像時使用，不隨遊戲發佈） | @dicebear/core、@dicebear/collection | Florian Körner | MIT | https://github.com/dicebear/dicebear |
| 桌布絨布質感、木框、按鈕、喊牌／胡牌特效、彩帶 | 自製 CSS / SVG 濾鏡（feTurbulence 雜訊）/ Canvas | 本專案 | 自有 | `public/style.css`、`public/app.js` |
| 音效（摸打牌聲、吃碰槓聽胡、胡牌樂句、輪到你提示） | Web Audio API 即時合成，無任何外部音檔 | 本專案 | 自有 | `public/app.js`（SND 物件） |
| WebSocket 函式庫 | ws 8 | ws contributors | MIT | https://github.com/websockets/ws |
| Postgres 連線（帳號／戰績） | pg 8 | Brian Carlson 等 | MIT | https://github.com/brianc/node-postgres |
| 電腦 AI（向聽數、牌效、防守） | 自行撰寫（`ai.js`）；向聽數結果與 garyleung142857/mahjong-tile-efficiency（MIT，未隨附）交叉比對 6 萬手驗證 | 本專案 | 自有 | `ai.js` |

說明：
- 本作品沒有使用任何「神來也麻將」的美術、商標、名稱或音效，只參考了它的操作流程（大廳 → 房間 → 牌局、大型動作按鈕、動畫回饋）。
- 原本也考慮用 Kenney.nl（CC0）音效包，但它的下載連結需要網站的簽章流程，無法在伺服器上直接取得，所以改用即時合成音效，沒有使用 Kenney 素材。
- 沒有使用 game-icons.net（CC BY 3.0）的素材，所以不需要額外標示姓名。
- CC0 不強制標示作者，這裡仍列出來源以示感謝。

## 場館插圖（v6）
- public/assets/venues/v1–v4.jpg：以 AI 影像生成工具為本專案原創生成（夜市小攤／河岸茶樓／老城會所／雲頂貴賓廳），無第三方素材。
- 遊戲幣僅為站內虛擬點數，無法兌換現金或任何真實利益，也不能購買。
