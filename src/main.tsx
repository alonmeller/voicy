import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { VoicyApp } from "./App";

// Keep the browser's "install app" offer so the profile menu can show it later.
addEventListener("beforeinstallprompt", (e) => {
  e.preventDefault();
  (window as any).__voicyInstall = e;
});

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <VoicyApp />
  </StrictMode>,
);
