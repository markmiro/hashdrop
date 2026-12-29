import { useSyncExternalStore } from "react";

/** Routes live after the `#`, so they work from any folder, gateway or file, and never reach a server. */
const subscribe = (cb: () => void) => {
  addEventListener("hashchange", cb);
  return () => removeEventListener("hashchange", cb);
};
const read = () => location.hash.replace(/^#\/?/, "");

export const useRoute = () => useSyncExternalStore(subscribe, read);
export const go = (path: string) => {
  location.hash = `/${path}`;
};
export const replace = (path: string) => {
  history.replaceState(null, "", `#/${path}`);
  dispatchEvent(new HashChangeEvent("hashchange"));
};
export const href = (path: string) => `#/${path}`;
