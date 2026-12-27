import type { Storage } from "@hashdrop/core";
import { createSetting } from "./store.ts";

export const storageSetting = createSetting<Storage | null>("storage", null);

/** Where links point when the app is running from a file on disk, which nobody else could open. */
export const PUBLIC_APP = import.meta.env.VITE_PUBLIC_APP ?? "";
export const linkBase = () => (location.protocol === "file:" ? PUBLIC_APP : location.href.split("#")[0]!);
