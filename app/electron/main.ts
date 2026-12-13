// The main process: one window, one asset engine, and the handlers that answer
// the page. Every path the page sends is checked against the workspace the user
// opened, so the page can never read a file outside it.
import { app, BrowserWindow, dialog, ipcMain, Menu, shell } from "electron";
import path from "node:path";
import { writeFileSync } from "node:fs";
import { AssetEngine, engineBinaryPath } from "./engine";
import { auditWorkspace } from "./audit";
import { isInside, isReadableAsset, scanWorkspace } from "./workspace";
import type { AuditReport, EngineStatus, GlbResult, WorkspaceInfo } from "../shared/types";

const appRoot = path.join(__dirname, "..");
let window: BrowserWindow | null = null;
let workspace: WorkspaceInfo | null = null;

const engine = new AssetEngine(
  engineBinaryPath({
    resourcesPath: process.resourcesPath,
    isPackaged: app.isPackaged,
    appRoot,
  }),
);

function createWindow(): void {
  window = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1024,
    minHeight: 640,
    show: false,
    backgroundColor: "#0d1014",
    title: "MIST FiveM Studio",
    autoHideMenuBar: false,
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webviewTag: false,
      spellcheck: false,
    },
  });

  window.once("ready-to-show", () => window?.show());
  window.on("closed", () => {
    window = null;
  });

  // No page can navigate the window away or open another one: the studio is
  // one page, and links belong in the user's browser.
  window.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith("https://")) void shell.openExternal(url);
    return { action: "deny" };
  });
  window.webContents.on("will-navigate", (event) => event.preventDefault());

  // A screenshot once the page has drawn (`MIST_SMOKE_SHOT`): the smoke test
  // uses it, and a normal run never sets it.
  const shot = process.env.MIST_SMOKE_SHOT;
  if (shot) {
    window.webContents.once("did-finish-load", () => {
      setTimeout(() => {
        void (async () => {
          try {
            const image = await window!.webContents.capturePage();
            writeFileSync(shot, image.toPNG());
            // The page's own words, so a run proves what it showed and not
            // only that it drew something (`MIST_SMOKE_TEXT`).
            const text = process.env.MIST_SMOKE_TEXT;
            if (text) {
              const body = await window!.webContents.executeJavaScript("document.body.innerText");
              writeFileSync(text, String(body));
            }
            console.log(`[smoke] wrote ${shot}`);
          } catch (error) {
            console.error("[smoke]", error);
          } finally {
            app.quit();
          }
        })();
      }, Number(process.env.MIST_SMOKE_DELAY ?? 6000));
    });
  }

  const devUrl = process.env.VITE_DEV_SERVER_URL;
  if (devUrl) void window.loadURL(devUrl);
  else void window.loadFile(path.join(appRoot, "dist", "index.html"));

  // A folder to open on start (`MIST_OPEN_WORKSPACE`), and a screenshot to
  // write once the page has drawn (`MIST_SMOKE_SHOT`): both are for the smoke
  // test and for support, and do nothing in a normal run.
  const startFolder = process.env.MIST_OPEN_WORKSPACE;
  if (startFolder) {
    try {
      workspace = scanWorkspace(startFolder);
    } catch (error) {
      console.error("[workspace]", error);
    }
  }

}

function send(action: string): void {
  window?.webContents.send(`menu:${action}`);
}

function buildMenu(): void {
  const menu = Menu.buildFromTemplate([
    {
      label: "File",
      submenu: [
        { label: "Open Folder…", accelerator: "CmdOrCtrl+O", click: () => send("open") },
        { label: "Rescan Workspace", accelerator: "F5", click: () => send("rescan") },
        { type: "separator" },
        { label: "Export Selected Model as glTF…", accelerator: "CmdOrCtrl+E", click: () => send("export") },
        { type: "separator" },
        { role: "quit" },
      ],
    },
    {
      label: "View",
      submenu: [
        { label: "Stream Audit", accelerator: "CmdOrCtrl+Shift+A", click: () => send("audit") },
        { type: "separator" },
        { role: "reload" },
        { role: "toggleDevTools" },
        { type: "separator" },
        { role: "resetZoom" },
        { role: "zoomIn" },
        { role: "zoomOut" },
        { role: "togglefullscreen" },
      ],
    },
    {
      label: "Help",
      submenu: [
        { label: "Project on GitHub", click: () => void shell.openExternal("https://github.com/MIST145/mist-fivem-studio") },
        { label: "About", click: () => {
          void dialog.showMessageBox({
            type: "info",
            title: "MIST FiveM Studio",
            message: `MIST FiveM Studio ${app.getVersion()}`,
            detail:
              "A workspace and asset viewer for FiveM development.\n\n" +
              "Reads YDR, YFT, YDD, YTD and YCD stream files, shows their real geometry, " +
              "textures and clips, and exports models as glTF.\n\n" +
              "Asset readers are derived from cfx-lua-ls by TGIANN (MIT). See THIRD_PARTY_NOTICES.md.",
          });
        } },
      ],
    },
  ]);
  Menu.setApplicationMenu(menu);
}

/** The workspace a path must belong to, or an error the page can show. */
function guard(filePath: unknown): string {
  if (typeof filePath !== "string" || !filePath) throw new Error("A file path is required.");
  if (!workspace) throw new Error("Open a FiveM server folder first.");
  if (!isInside(workspace.root, filePath)) {
    throw new Error("That file is outside the folder you opened.");
  }
  if (!isReadableAsset(filePath)) {
    throw new Error("The viewer reads .ydr, .yft, .ydd, .ytd and .ycd files.");
  }
  return filePath;
}

ipcMain.handle("workspace:pick", async (): Promise<WorkspaceInfo | null> => {
  const result = await dialog.showOpenDialog({
    title: "Open a FiveM server folder",
    properties: ["openDirectory"],
    buttonLabel: "Open folder",
  });
  if (result.canceled || result.filePaths.length === 0) return null;
  workspace = scanWorkspace(result.filePaths[0]);
  return workspace;
});

ipcMain.handle("workspace:open", (_event, root: unknown): WorkspaceInfo => {
  if (typeof root !== "string" || !root) throw new Error("A folder path is required.");
  workspace = scanWorkspace(root);
  return workspace;
});

ipcMain.handle("workspace:current", (): WorkspaceInfo | null => workspace);

ipcMain.handle("workspace:audit", (_event, root: unknown): AuditReport => {
  if (workspace && typeof root === "string" && root !== workspace.root) {
    workspace = scanWorkspace(root);
  }
  if (!workspace) throw new Error("Open a FiveM server folder first.");
  return auditWorkspace(workspace);
});

ipcMain.handle("asset:info", (_event, filePath: unknown) => engine.request("info", { path: guard(filePath) }));

ipcMain.handle("asset:mesh", (_event, filePath: unknown, drawable: unknown, lod: unknown) =>
  engine.request("mesh", {
    path: guard(filePath),
    drawable: typeof drawable === "number" ? drawable : 0,
    lod: typeof lod === "number" ? lod : 0,
  }),
);

ipcMain.handle("asset:texture", (_event, filePath: unknown, index: unknown, drawable: unknown) =>
  engine.request("texture", {
    path: guard(filePath),
    texture: typeof index === "number" ? index : 0,
    ...(typeof drawable === "number" ? { drawable } : {}),
  }),
);

ipcMain.handle("asset:pose", (_event, filePath: unknown, clip: unknown) =>
  engine.request("pose", { path: guard(filePath), clip: typeof clip === "number" ? clip : 0 }),
);

ipcMain.handle("asset:glb", async (_event, filePath: unknown, drawable: unknown, lod: unknown): Promise<GlbResult | null> => {
  const source = guard(filePath);
  const suggested = `${path.basename(source, path.extname(source))}.glb`;
  const result = await dialog.showSaveDialog({
    title: "Export model as glTF",
    defaultPath: path.join(path.dirname(source), suggested),
    filters: [{ name: "glTF binary", extensions: ["glb"] }],
  });
  if (result.canceled || !result.filePath) return null;
  return engine.request<GlbResult>("glb", {
    path: source,
    drawable: typeof drawable === "number" ? drawable : 0,
    lod: typeof lod === "number" ? lod : 0,
    out: result.filePath,
  });
});

ipcMain.handle("engine:status", async (): Promise<EngineStatus> => {
  try {
    const info = await engine.request<{ version: string }>("ping");
    return { running: true, version: info.version, path: engine.path, error: null };
  } catch (error) {
    return { running: false, version: null, path: engine.path, error: (error as Error).message };
  }
});

ipcMain.handle("app:start-asset", (): string | null => process.env.MIST_SMOKE_ASSET ?? null);

ipcMain.handle("shell:open", async (_event, url: unknown): Promise<void> => {
  if (typeof url !== "string" || !/^https:\/\//.test(url)) throw new Error("Only https links are opened.");
  await shell.openExternal(url);
});

ipcMain.handle("shell:reveal", (_event, filePath: unknown): void => {
  shell.showItemInFolder(guard(filePath));
});

app.whenReady().then(() => {
  buildMenu();
  createWindow();
  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on("window-all-closed", () => {
  engine.dispose();
  if (process.platform !== "darwin") app.quit();
});

app.on("before-quit", () => engine.dispose());
