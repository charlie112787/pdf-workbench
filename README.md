# 紙頁工坊｜PDF 編排工作台

一個完全在瀏覽器本機執行的純前端 PDF 編輯器：匯入多份 PDF、拖曳排序整份文件、逐頁旋轉／複製／刪除／搬移／插入空白頁／高畫質預覽，完成後直接匯出。所有解析與匯出都在使用者的裝置上進行（`pdfjs-dist` + `pdf-lib`），**檔案絕不會上傳到任何伺服器**。

- 線上版（啟用 GitHub Pages 後）：<https://charlie112787.github.io/pdf-workbench/>
- 授權：[MIT](LICENSE)

## 主要功能

- **多檔合併與排序**：一次拖入多份 PDF，各檔案自動標示色點；單份 PDF 直接進入逐頁編排，多份 PDF 先排文件順序。
- **符合直覺的選取與批次操作**：
  - 勾選頁面左上角核取方塊可直接多選（不取消已選項目）。
  - 支援 `Shift` 連選、`Ctrl / Cmd` 多選、`Esc` 取消選取、點擊空白處取消選取。
  - 內建**智慧選取**（全選、反選、奇數頁、偶數頁、頁碼範圍如 `1-3, 5, 8-10`）。
- **單頁快速工具、手寫／打字標註與高畫質放大預覽**：
  - 滑鼠移至頁面卡片即可放大預覽、開啟**手寫／打字標註**、左轉、右轉、複製、刪除。
  - 標註彈窗支援**自由手寫畫筆**（滑鼠與觸控螢幕皆可）與**點擊打字**（支援繁體中文、換行、字級／色票切換與拖曳定位），即時顯示在頁面卡片並於匯出時保留原 PDF 向量清晰度。
  - 雙擊頁面開啟高畫質燈箱（支援鍵盤 `←` / `→` 切頁）。
- **PDF 壓縮與最大大小限制**：匯出時可選擇「原始畫質」、「平衡壓縮」、「高度壓縮」或「**限制最大大小（MB）**」（提供 1 / 2 / 5 / 10 MB 快速選項與自訂上限；若原檔已低於上限則自動保留無損畫質）。
- **全裝置自動排版（RWD）**：針對桌機、平板與手機自動調整工具列、卡片網格、側邊檔案抽屜與彈窗尺寸，避免內容超出畫面。
- **實用進階工具**：插入空白頁、反轉頁序、依來源檔案快速選取、智慧建議輸出檔名、完整 Undo / Redo（支援 `Ctrl+Z` / `Ctrl+Y`）。
- **獨立靜態網頁部署**：可一鍵輸出至 `docs/` 資料夾，直接部署到 **GitHub Pages**、**Cloudflare Pages** 或任意靜態空間（全程使用相對路徑，根目錄與子路徑皆可正常執行）。

## 使用前請注意

- 三種壓縮模式都會把頁面**重新轉成 JPEG 圖片**，壓縮後的文字無法再選取或搜尋，連結與表單也會失效。需要保留這些內容時請選「原始畫質」。若壓縮後沒有比較小，會自動改用無損版本。
- 有密碼保護的 PDF 可能無法匯入，請先自行解除保護。
- 標註會以透明圖片疊在頁面上，匯出後不能再逐筆編輯。
- 編輯進度只存在於目前的分頁，重新整理或關閉後不會保留。
- 所有處理都使用裝置的記憶體，檔案很大或頁數很多時會比較慢。

## 開始使用

需要 [Node.js](https://nodejs.org/) 22.13 以上。

```sh
git clone https://github.com/charlie112787/pdf-workbench.git
cd pdf-workbench
npm install
npm run dev:pages
```

開啟 <http://localhost:5174> 即可使用。

### 常用指令

| 指令 | 用途 |
| --- | --- |
| `npm run dev:pages` | 獨立網頁開發模式（建議使用） |
| `npm run build:pages` | 建置靜態網頁到 `docs/` |
| `npm run preview:pages` | 在本機預覽 `docs/` 的建置結果 |
| `npm run lint` | ESLint 檢查 |
| `npm run typecheck` | TypeScript 型別檢查 |
| `npm run dev` | vinext 開發伺服器（<http://localhost:5173>） |
| `npm run build:desktop` | 建置桌面版要用的網頁到 `out/` |
| `npm run electron:start` | 啟動 Electron 桌面版（需先執行 `build:desktop`） |
| `npm run electron:dist` | 打包 Windows 安裝檔到 `release/` |

## 部署

`docs/` 是已建置好的靜態網站，全部使用相對路徑，放在根目錄或子路徑都能執行。修改程式後請重新執行 `npm run build:pages`，並一併提交 `docs/`。

### GitHub Pages

1. 前往 repository 的 **Settings → Pages**。
2. **Source** 選擇 `Deploy from a branch`。
3. Branch 選 `main`，資料夾選 `/docs`，按下 Save。

### Cloudflare Pages

- **直接上傳**：在 Cloudflare Dashboard 建立 Pages 專案，把整個 `docs/` 資料夾拖進去。
- **連結 Git**：Build command 填 `npm run build:pages`，Build output directory 填 `docs`。
- **命令列**：登入 Wrangler 後執行 `npm run deploy:pages`（專案名稱預設為 `pdf-workbench`，可在 `package.json` 修改）。

## 專案結構

| 路徑 | 內容 |
| --- | --- |
| `components/pdf-editor/PdfWorkbench.tsx` | 主工作台狀態、快捷鍵與整體介面 |
| `components/pdf-editor/SortableCards.tsx` | 可拖曳的檔案列、文件卡片與頁面卡片 |
| `components/pdf-editor/PagePreviewModal.tsx` | 單頁高畫質預覽 |
| `components/pdf-editor/PageAnnotateModal.tsx` | 手寫與打字標註 |
| `components/pdf-editor/SmartSelectPopover.tsx` | 智慧選取 |
| `components/ui/` | shadcn/ui 基礎元件 |
| `lib/pdf/` | PDF 解析、渲染、壓縮與匯出核心，以及資料型別 |
| `web/`、`vite.pages.config.ts` | 獨立靜態網頁的入口與建置設定 |
| `app/`、`vite.config.ts`、`next.config.ts` | Next.js／vinext 版本的入口與設定 |
| `electron/` | 桌面版主程序 |
| `docs/` | 已建置的靜態網站 |

## 參與開發

歡迎開 Issue 回報問題或送 Pull Request。送出前請先確認以下指令都能通過：

```sh
npm run lint
npm run typecheck
npm run build:pages
```

回報 PDF 相關問題時，請勿上傳含有個人資料的檔案。

若更新 `pdfjs-dist`，請同時把 `node_modules/pdfjs-dist/legacy/build/pdf.worker.min.mjs` 複製到 `public/`，兩者版本必須一致。

## 授權

本專案採用 [MIT License](LICENSE)。第三方元件的授權請見 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。
