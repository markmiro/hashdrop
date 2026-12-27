import { createRoot } from "react-dom/client";
import { App } from "./App.tsx";
import { advanceAll, loadDrops, sweepFiles } from "./lib/drops.ts";
import { startTheme } from "./lib/theme.ts";
import "./styles.css";

createRoot(document.getElementById("root")!).render(<App />);
startTheme();
void loadDrops().then(() => {
  void advanceAll();
  setTimeout(sweepFiles, 5000);
});
addEventListener("online", () => void advanceAll());
// Keep the documents when the browser is short on space, if it lets us ask.
void navigator.storage?.persist?.().catch(() => {});
