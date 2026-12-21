# 三題分流照護系統——社會衰弱組實作原型

社區高齡孤獨感三題量表（Hughes 3-item）初篩、依單題類型分流照護，並以 HL7 FHIR R4／TW Core IG 留存結果。全程只使用**虛構個案**，不含任何 HRS 個人層級資料，也未串接真實醫院系統。

## 檔案結構
- `public/index.html`、`public/styles.css`、`public/theme.css`（可可蜂蜜主題與社區插畫）：三頁籤介面（初評與分流、據點追蹤、FHIR 輸出與驗證）
- `public/fhir_engine.js`：計分規則（SAS `ROUNDE()` 同款 banker's rounding；3/3 完整、2/3 估分、<2 題 `dataAbsentReason` 三軌）、觸發條件、分流措施、FHIR Bundle 產生
- `public/app.js`：前端互動；有後端時把個案存到資料庫，雙擊離線開啟時存在瀏覽器 localStorage
- `server.js`：Express 後端，提供網頁與 `/api/cases`；設定 `DATABASE_URL` 時使用 Neon Postgres，否則用記憶體
- `render.yaml`：Render 部署設定

## 第四部分（三題分流照護）
- 使用流程（簡報 p41）：01 使用者 → 02 觸發條件 → 03 操作步驟 → 04 後續處理，隨作答即時更新。
- 觸發條件：總分 ≥6 啟動照護；任一題「常常」進一步關懷；有效作答 <2 題人工追蹤。
- 分流措施（簡報 p40）：缺乏陪伴 → 穩定陪伴；覺得被排除 → 促進融入；與他人隔絕 → 重建連結。勾選的措施寫入 FHIR `ServiceRequest.orderDetail`。
- 長者自填模式：大字、一題一頁。
- 據點追蹤（簡報 p44）：量表完成率、篩檢到轉介時間、複評分數變化。
- 個案追蹤時間軸：在據點追蹤清單點「追蹤」，查看歷次分數走勢、轉介後狀態（待聯絡／已聯絡／已參加／未參加）與下次複評日。
- 上台展示模式：按頁首「▶ 上台展示」或網址加 `?demo`，13 步導覽 A／B／C 情境、長者自填、追蹤與 FHIR 驗證；鍵盤 ← → 或簡報筆切換，首尾頁有網站 QR code。

## 開啟方式
**離線展示**：雙擊 `public/index.html`（Chrome 或 Edge），不需安裝。

**本機伺服器**：
```
npm install
npm start
```
開啟 http://localhost:3000 。未設定 `DATABASE_URL` 時資料存在記憶體，重開伺服器會回到預設 6 筆虛構個案。

## 部署（GitHub + Neon + Render）
1. **Neon**：建立 Project，複製 connection string（`postgresql://...?sslmode=require`）。資料表會在第一次啟動時自動建立。
2. **Render**：New → Blueprint（或 Web Service）→ 連結這個 GitHub repo。Render 讀 `render.yaml`：Build `npm install`、Start `npm start`。
3. 在 Render 的 Environment 新增 `DATABASE_URL`，貼上 Neon 的 connection string。**不要把它寫進程式碼或 commit。**
4. 部署完成後開啟 Render 給的網址；右上角顯示「雲端資料庫」代表已連上 Neon。

## API
| 方法 | 路徑 | 說明 |
|---|---|---|
| GET | `/api/health` | 狀態與目前儲存方式（`neon`／`memory`） |
| GET | `/api/cases` | 全部個案 |
| PUT | `/api/cases/:caseId` | 新增或更新一筆（只接受固定欄位） |
| POST | `/api/seed` | 資料表為空時寫入預設虛構個案 |
| POST | `/api/reset` | 「重設虛構個案」按鈕 |

這是教學展示用，API 沒有登入驗證；請勿輸入真實個資。
