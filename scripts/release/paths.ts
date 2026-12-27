import { homedir } from "node:os";
import { join } from "node:path";

export const REPO = join(import.meta.dirname, "../..");
export const KEY_PATH = join(homedir(), ".config/hashdrop/release-key.json");
export const DEV_KEY_PATH = join(import.meta.dirname, "test/DEVELOPMENT-KEY.json");
