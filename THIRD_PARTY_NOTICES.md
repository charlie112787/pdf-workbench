# 第三方授權聲明

本專案自身的程式碼採用 [MIT License](LICENSE)。以下是直接收錄在此 repository，或打包進 `docs/` 的主要第三方元件，各自適用原本的授權條款。

## 直接收錄的檔案

| 檔案 | 來源 | 授權 |
| --- | --- | --- |
| `public/pdf.worker.min.mjs`、`docs/pdf.worker.min.mjs` | [PDF.js](https://github.com/mozilla/pdf.js)（`pdfjs-dist` 6.3.289，未修改） | Apache-2.0（檔頭保留原始聲明） |
| `components/ui/` | [shadcn/ui](https://github.com/shadcn-ui/ui) | MIT |
| `vendor/shadcn-tailwind-4.13.0.css` | [shadcn/ui](https://github.com/shadcn-ui/ui) | MIT（[授權全文](vendor/shadcn-tailwind-4.13.0.LICENSE.md)） |

## 主要相依套件

| 套件 | 授權 |
| --- | --- |
| `pdfjs-dist`、`class-variance-authority` | Apache-2.0 |
| `pdf-lib`、`react`、`react-dom`、`@dnd-kit/*`、`radix-ui`、`sonner`、`tailwindcss`、`tw-animate-css`、`clsx`、`tailwind-merge`、`next`、`electron` | MIT |
| `lucide-react` | ISC |

完整的相依套件與版本請見 `package-lock.json`；安裝後可在 `node_modules/<套件名稱>/` 查看各自的授權全文。
