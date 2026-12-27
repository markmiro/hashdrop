/** Inside a test frame: a separate, empty library, no lasting settings, and no outside network. */
export function start() {
  const open = IDBFactory.prototype.open;
  IDBFactory.prototype.open = function (name: string, v?: number) { return open.call(this, `${name}-test`, v); };
  indexedDB.deleteDatabase("hashdrop-test");
  Storage.prototype.setItem = () => {};
  Storage.prototype.removeItem = () => {};
  const real = window.fetch;
  window.fetch = (input, init) => {
    const url = new URL(input instanceof Request ? input.url : String(input), location.href);
    return url.origin === location.origin || url.hostname === "127.0.0.1" ? real(input, init) : Promise.reject(new TypeError("Test pages stay offline"));
  };
  addEventListener("message", ({ data, source }) => {
    if (source !== parent || !data?.hd) return;
    if (data.dark !== undefined) {
      document.documentElement.classList.toggle("dark", data.dark);
      void import("../lib/theme.ts").then((m) => m.setMode(data.dark ? "dark" : "light"));
    }
    if (data.dir) document.documentElement.dir = data.dir;
    if (data.slow !== undefined) slow = data.slow;
  });
  let slow = false;
  const tick = () => {
    for (const a of document.getAnimations()) if (a.playbackRate !== (slow ? 0.1 : 1)) a.updatePlaybackRate(slow ? 0.1 : 1);
    requestAnimationFrame(tick);
  };
  tick();
  parent.postMessage({ hd: "ready" }, location.origin === "null" ? "*" : location.origin);
}
