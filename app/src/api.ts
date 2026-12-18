// The page's typed view of the preload bridge, plus the one place errors from
// the main process are turned into something readable.
import type { MistApi } from "../shared/types";
import { createWebApi } from "./web/api";

declare global {
  interface Window {
    mist: MistApi;
  }
}

/**
 * Electron hands the page a bridge; the Android build has none, so the same
 * interface is created in the page over WebAssembly.
 */
export const api: MistApi = window.mist ?? (await createWebApi());

/** A short, human reason from whatever the IPC call threw. */
export function reason(error: unknown): string {
  const text = error instanceof Error ? error.message : String(error);
  return text.replace(/^Error invoking remote method '[^']+':\s*/, "").replace(/^Error:\s*/, "");
}
