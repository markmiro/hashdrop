import { useSyncExternalStore } from "react";

/** A value components can subscribe to. */
export function createStore<T>(value: T) {
  const listeners = new Set<() => void>();
  return {
    get: () => value,
    set(next: T | ((old: T) => T)) {
      const v = typeof next === "function" ? (next as (old: T) => T)(value) : next;
      if (Object.is(v, value)) return;
      value = v;
      for (const l of listeners) l();
    },
    subscribe(l: () => void) {
      listeners.add(l);
      return () => void listeners.delete(l);
    },
  };
}
export type Store<T> = ReturnType<typeof createStore<T>>;
export const useStore = <T,>(s: Store<T>) => useSyncExternalStore(s.subscribe, s.get);

/** A small setting, remembered on this device. */
export function createSetting<T>(key: string, fallback: T) {
  let value = fallback;
  try {
    const saved = localStorage.getItem(`hd:${key}`);
    if (saved !== null) value = JSON.parse(saved);
  } catch {}
  const store = createStore(value);
  store.subscribe(() => {
    try {
      localStorage.setItem(`hd:${key}`, JSON.stringify(store.get()));
    } catch {}
  });
  return store;
}
