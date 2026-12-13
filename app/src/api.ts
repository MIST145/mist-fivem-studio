// The page's typed view of the preload bridge, plus the one place errors from
// the main process are turned into something readable.
import type { MistApi } from "../shared/types";

declare global {
  interface Window {
    mist: MistApi;
  }
}

export const api: MistApi = window.mist;

/** A short, human reason from whatever the IPC call threw. */
export function reason(error: unknown): string {
  const text = error instanceof Error ? error.message : String(error);
  return text.replace(/^Error invoking remote method '[^']+':\s*/, "").replace(/^Error:\s*/, "");
}
