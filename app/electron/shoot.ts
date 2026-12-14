// The photo shoot itself: a window of its own draws each prop through the same
// viewer the app uses, and this writes the frames out. Nothing is drawn here,
// and nothing is invented: every photo is a capture of a real decoded model.
import { BrowserWindow, dialog, ipcMain } from "electron";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import type {
  ArchetypeRef,
  AssetInfo,
  PhotoOptions,
  PhotoProgress,
  PhotoReport,
  PhotoSkip,
  PhotoTarget,
  WorkspaceInfo,
} from "../shared/types";
import { indexCsv, photoFileName, planPhotos, type IndexRow } from "./photos";

interface ShootContext {
  root: string;
  workspace: WorkspaceInfo;
  preload: string;
  page: string;
  archetypes: () => Promise<ArchetypeRef[]>;
  info: (filePath: string) => Promise<AssetInfo>;
}

let shooting = false;
let cancelled = false;

export function isShooting(): boolean {
  return shooting;
}

export function cancelShoot(): void {
  cancelled = true;
}

/**
 * Waits for the page to hand over the pixels it drew. The page reads its own
 * canvas back, so the photo is exactly what the viewer rendered.
 */
function waitForFrame(timeoutMs: number): Promise<Buffer | null> {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (png: Buffer | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      ipcMain.removeListener("photo:frame", onFrame);
      ipcMain.removeListener("photo:failed", onFailed);
      resolve(png);
    };
    const onFrame = (_event: Electron.IpcMainEvent, dataUrl: string) => {
      const base64 = String(dataUrl).split(",")[1] ?? "";
      finish(base64 ? Buffer.from(base64, "base64") : null);
    };
    const onFailed = (_event: Electron.IpcMainEvent, reason: string) => {
      console.error("[photo]", reason);
      finish(null);
    };
    const timer = setTimeout(() => finish(null), timeoutMs);
    ipcMain.on("photo:frame", onFrame);
    ipcMain.on("photo:failed", onFailed);
  });
}

export async function runShoot(
  options: PhotoOptions,
  context: ShootContext,
  onProgress: (progress: PhotoProgress) => void,
): Promise<PhotoReport> {
  if (shooting) throw new Error("a photo shoot is already running");
  shooting = true;
  cancelled = false;
  const started = Date.now();
  const outDir = options.outDir;
  mkdirSync(outDir, { recursive: true });

  const archetypes = options.scope === "props" ? await context.archetypes() : [];
  const plan = planPhotos({ assets: context.workspace.assets, archetypes, scope: options.scope });

  const skipped: PhotoSkip[] = [...plan.skipped];
  const failed: PhotoSkip[] = [];
  const rows: IndexRow[] = [];
  const taken = new Set<string>();
  let written = 0;

  const window = new BrowserWindow({
    width: options.size,
    height: options.size,
    useContentSize: true,
    show: false,
    backgroundColor: "#0b0e12",
    webPreferences: {
      preload: context.preload,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      // A hidden window throttles timers and animation frames, and the frame
      // has to be drawn before it can be captured.
      backgroundThrottling: false,
    },
  });
  // No menu bar: it would take height away from the square being captured.
  window.setMenu(null);
  window.setMenuBarVisibility(false);

  try {
    if (process.env.MIST_SMOKE_SHOOT) {
      window.webContents.on("console-message", (_event, _level, message) => console.log("[photo]", message));
    }
    await window.loadFile(context.page, { search: "?photo=1" });
    window.setContentSize(options.size, options.size);
    await new Promise((resolve) => setTimeout(resolve, 300));

    for (const target of plan.targets) {
      if (cancelled) break;
      const name = photoFileName(target.name, taken);
      try {
        // A prop with no drawable has nothing to photograph; say so instead of
        // writing a photo of an empty stage.
        const info = await context.info(target.path);
        if (info.kind !== "model" || info.drawables.length === 0) {
          skipped.push({
            name: target.name,
            reason: info.kind === "model" ? "the file holds no drawable" : `the file is ${info.kind}`,
          });
          continue;
        }
        window.webContents.send("photo:load", target);
        const png = await waitForFrame(20000);
        if (!png) {
          failed.push({ name: target.name, reason: "the frame was not drawn in time" });
          continue;
        }
        writeFileSync(path.join(outDir, name), png);
        written++;
        rows.push({
          name: target.name,
          photo: name,
          file: target.relPath,
          archetype: target.archetype,
          textureDictionary: target.textureDictionary,
        });
        onProgress({ done: written, total: plan.targets.length, name: target.name, photo: name });
      } catch (error) {
        failed.push({ name: target.name, reason: error instanceof Error ? error.message : String(error) });
      }
    }
  } finally {
    window.destroy();
    shooting = false;
  }

  const indexFile = path.join(outDir, "index.json");
  writeFileSync(
    indexFile,
    `${JSON.stringify(
      { generatedAt: new Date().toISOString(), size: options.size, scope: options.scope, props: rows, skipped, failed },
      null,
      2,
    )}\n`,
  );
  writeFileSync(path.join(outDir, "index.csv"), indexCsv(rows));

  return {
    outDir,
    written,
    failed,
    skipped,
    index: indexFile,
    seconds: Math.round((Date.now() - started) / 1000),
    cancelled,
  };
}

/** The folder picker, kept next to the shoot it belongs to. */
export async function choosePhotoFolder(parent: BrowserWindow | null, fallback: string): Promise<string | null> {
  const answer = await dialog.showOpenDialog(parent ?? undefined!, {
    title: "Where should the photos go?",
    defaultPath: fallback,
    properties: ["openDirectory", "createDirectory"],
  });
  return answer.canceled ? null : (answer.filePaths[0] ?? null);
}

export type { PhotoTarget };
