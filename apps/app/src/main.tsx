import { createRoot } from "react-dom/client";
import { App } from "./App.tsx";
import { advanceAll, loadDrops, sweepFiles } from "./lib/drops.ts";
import { startTheme } from "./lib/theme.ts";
import { checkAtStart } from "./lib/updates.ts";
import "./styles.css";

createRoot(document.getElementById("root")!).render(<App />);
startTheme();
void loadDrops().then(() => {
  void advanceAll();
  // Not while drops are arriving from an older copy: their documents would look like leftovers.
  if (!location.hash.startsWith("#/move/")) setTimeout(sweepFiles, 5000);
});
checkAtStart();
addEventListener("online", () => void advanceAll());
// Keep the documents when the browser is short on space, if it lets us ask.
void navigator.storage?.persist?.().catch(() => {});
