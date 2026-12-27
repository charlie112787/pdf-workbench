import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import "../app/globals.css";
import { PdfWorkbench } from "@/components/pdf-editor/PdfWorkbench";

const rootEl = document.getElementById("root");
if (rootEl) {
  createRoot(rootEl).render(
    <StrictMode>
      <PdfWorkbench />
    </StrictMode>,
  );
}
