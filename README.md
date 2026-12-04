# 美式換牌台灣麻將・好友連線版（mahjong-online）

台灣16張麻將，含三階段換牌、吃／碰／槓／聽／胡。4 人線上對戰：開房間（4 位數房號／分享連結）、空位由電腦補上、斷線由電腦代打且可重連接手。單一 Node 伺服器同時提供網頁與 WebSocket（`/ws`），遊戲邏輯都在伺服器上（防作弊）。

## 本機執行
```
npm ci
node server.js      # http://localhost:18780 （可用 PORT 環境變數改埠）
```
健康檢查：`GET /healthz` → `{"ok":true,...}`

## 部署到 Render（免費方案）
本資料夾根目錄的 `render.yaml` 是 Render Blueprint：
1. 把這個資料夾推到 GitHub repo。
2. Render Dashboard → New → Blueprint → 選這個 repo → Apply。
3. 部署完成後網址為 `https://mahjong-online-xxxx.onrender.com`（實際名稱以 Render 顯示為準）。

免費方案注意：閒置 15 分鐘會休眠，下次打開約需 1 分鐘喚醒（網頁會顯示「伺服器喚醒中」）；房間存在記憶體，休眠／重新部署後進行中的房間會消失。

## 檔案
- `server.js`：HTTP 靜態檔 + WebSocket、房間／重連／電腦補位、SIGTERM 優雅關機
- `engine.js`：規則引擎
- `public/`：前端與素材（授權見 `CREDITS.md`）
- `render.yaml`：Render Blueprint
