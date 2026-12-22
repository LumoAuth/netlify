import "./index.css";
import { NetlifyExtensionUI } from "@netlify/sdk/ui/react/components";
import { createRoot } from "react-dom/client";
import { App } from "./App.js";

createRoot(document.getElementById("root")!).render(
  <NetlifyExtensionUI>
    <App />
  </NetlifyExtensionUI>,
);
