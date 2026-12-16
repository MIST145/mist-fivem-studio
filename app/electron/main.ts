// The main process: one window, one asset engine, and the handlers that answer
// the page. Every path the page sends is checked against the workspace the user
// opened, so the page can never read a file outside it.
import { app, BrowserWindow, dialog, ipcMain, Menu, shell } from "electron";
import path from "node:path";
import { writeFileSync } from "node:fs";
import { AssetEngine, engineBinaryPath } from "./engine";
import { auditWorkspace } from "./audit";
import { isInside, isReadableAsset, scanWorkspace } from "./workspace";
import { assignMaterials, buildPool, pickDictionaryByContent, pickTextureIndex, resolveTexture, textureCandidates, type PoolSource } from "./textures";
import { cancelShoot, choosePhotoFolder, isShooting, runShoot } from "./shoot";
import type {
  ArchetypeRef,
  AssetInfo,
  AuditReport,
  EngineStatus,
  GlbResult,
  PhotoOptions,
  ResolvedTexture,
  WorkspaceInfo,
} from "../shared/types";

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
  // A whole shoot from the command line (`MIST_SMOKE_SHOOT=<folder>`), so the
  // photographer can be proved without a person clicking anything.
  const shoot = process.env.MIST_SMOKE_SHOOT;
  if (shoot) {
    window.webContents.once("did-finish-load", () => {
      setTimeout(() => {
        void (async () => {
          try {
            const current = workspace;
            if (!current) throw new Error("no workspace");
            const report = await runShoot(
              { outDir: shoot, size: 512, scope: process.env.MIST_SMOKE_SCOPE === "models" ? "models" : "props" },
              {
                root: current.root,
                workspace: current,
                preload: path.join(__dirname, "preload.js"),
                page: path.join(appRoot, "dist", "index.html"),
                archetypes: () => archetypesOf(current),
                info: async (filePath) => (await engine.request("info", { path: filePath })) as AssetInfo,
              },
              () => undefined,
            );
            console.log(`[shoot] ${JSON.stringify(report)}`);
          } catch (error) {
            console.error("[shoot]", error);
          } finally {
            app.quit();
          }
        })();
      }, 1500);
    });
  }

  // Presses a button by its visible words (`MIST_SMOKE_CLICK`), so a panel can
  // be proved to open without a person clicking.
  const click = process.env.MIST_SMOKE_CLICK;
  if (click) {
    window.webContents.once("did-finish-load", () => {
      setTimeout(() => {
        void window?.webContents
          .executeJavaScript(
            `(() => { const b = [...document.querySelectorAll("button")].find((el) => el.innerText.trim().includes(${JSON.stringify(click)})); if (!b) return "no button"; b.click(); return "clicked"; })()`,
          )
          .then((answer) => console.log(`[smoke] ${answer} ${click}`))
          .catch((error) => console.error("[smoke]", error));
      }, 2500);
    });
  }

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

// The archetypes of every `.ytyp` in the workspace, read once and kept until a
// file changes: a prop is named by its archetype, and the archetype is where its
// texture dictionary is written down.
type ArchetypeCache = { key: string; value: ArchetypeRef[] };
let archetypeCache: ArchetypeCache | null = null;

async function archetypesOf(current: WorkspaceInfo): Promise<ArchetypeRef[]> {
  const key = `${current.root}|${current.scannedAt}`;
  if (archetypeCache?.key === key) return archetypeCache.value;
  const out: ArchetypeRef[] = [];
  for (const file of current.typeFiles) {
    try {
      const info = (await engine.request("info", { path: file.path })) as AssetInfo;
      for (const archetype of info.kind === "archetypes" ? info.archetypes : []) {
        out.push({
          name: archetype.name,
          assetName: archetype.assetName,
          textureDictionary: archetype.textureDictionary,
          clipDictionary: archetype.clipDictionary,
          drawableDictionary: archetype.drawableDictionary,
          assetType: archetype.assetType,
          file: file.path,
          resource: file.resource,
        });
      }
    } catch {
      // A file the engine cannot read is not a reason to lose the others.
    }
  }
  archetypeCache = { key, value: out };
  return out;
}

ipcMain.handle("photo:run", async (event, options: unknown): Promise<unknown> => {
  const current = workspace;
  if (!current) throw new Error("open a server folder first");
  if (isShooting()) throw new Error("a photo shoot is already running");
  const asked = (options ?? {}) as Partial<PhotoOptions>;
  const outDir = typeof asked.outDir === "string" && asked.outDir ? asked.outDir : path.join(current.root, "prop-photos");
  const size = [512, 1024, 2048].includes(Number(asked.size)) ? Number(asked.size) : 1024;
  const scope = asked.scope === "models" ? "models" : "props";
  return runShoot(
    { outDir, size, scope },
    {
      root: current.root,
      workspace: current,
      preload: path.join(__dirname, "preload.js"),
      page: path.join(appRoot, "dist", "index.html"),
      archetypes: () => archetypesOf(current),
      info: async (filePath) => (await engine.request("info", { path: filePath })) as AssetInfo,
    },
    (progress) => {
      if (!event.sender.isDestroyed()) event.sender.send("photo:progress", progress);
    },
  );
});

ipcMain.handle("photo:cancel", () => {
  cancelShoot();
});

ipcMain.handle("photo:folder", async () => {
  const current = workspace;
  const chosen = await choosePhotoFolder(window, current ? path.join(current.root, "prop-photos") : app.getPath("pictures"));
  return chosen;
});

ipcMain.handle("workspace:archetypes", async (): Promise<ArchetypeRef[]> => {
  const current = workspace;
  if (!current) return [];
  return archetypesOf(current);
});

/**
 * The texture names inside each dictionary, read once and kept. Finding the
 * dictionary by its contents means opening the files, and a folder of props
 * shares the same handful of dictionaries.
 */
const dictionaryNames = new Map<string, string[]>();

async function namesOf(dictionaryPath: string): Promise<string[]> {
  const cached = dictionaryNames.get(dictionaryPath);
  if (cached) return cached;
  try {
    const info = (await engine.request("info", { path: dictionaryPath })) as AssetInfo;
    const names =
      info.kind === "textures"
        ? info.textures.map((texture) => texture.name).filter((name): name is string => Boolean(name))
        : [];
    dictionaryNames.set(dictionaryPath, names);
    return names;
  } catch {
    dictionaryNames.set(dictionaryPath, []);
    return [];
  }
}

ipcMain.handle("asset:textures", async (_event, filePath: unknown, drawableIndex: unknown, materialCount: unknown): Promise<ResolvedTexture> => {
  const current = workspace;
  const target = guard(filePath);
  const empty: ResolvedTexture = {
    path: null,
    source: "none",
    detail: "no workspace is open",
    candidates: [],
    textureIndex: 0,
    textureName: null,
    set: null,
  };
  if (!current) return empty;

  const info = (await engine.request("info", { path: target })) as AssetInfo;
  const drawable =
    info.kind === "model"
      ? info.drawables[typeof drawableIndex === "number" ? drawableIndex : 0]
      : undefined;
  // The drawable's own dictionary, by name, because index 0 of a model that
  // carries a colour map, a normal map and a mask is often the wrong one.
  const embeddedNames = (drawable?.textures ?? [])
    .map((texture) => texture.name)
    .filter((name): name is string => Boolean(name));
  const embedded = embeddedNames.length;
  const asset = current.assets.find((a) => a.path === target);
  const resource = asset?.relPath.split("/")[0] ?? "";

  const input = {
    assetPath: target,
    embedded,
    resource,
    textureFiles: current.textureFiles,
    archetypes: await archetypesOf(current),
  };
  const source = resolveTexture(input);

  // The picker needs a count per dictionary, so each candidate is opened once.
  const candidates: ResolvedTexture["candidates"] = [];
  for (const candidate of textureCandidates(input).slice(0, 12)) {
    try {
      const dictionary = (await engine.request("info", { path: candidate.path })) as AssetInfo;
      candidates.push({
        path: candidate.path,
        name: candidate.name,
        source: candidate.source,
        textures: dictionary.kind === "textures" ? dictionary.textures.length : 0,
      });
    } catch {
      candidates.push({ path: candidate.path, name: candidate.name, source: candidate.source, textures: 0 });
    }
  }

  // ---- the texture set: every dictionary this model can read ----------------
  const stem = path.basename(target, path.extname(target));

  /** The pool and the per-material bindings, for whichever dictionary won. */
  const buildSet = async (extra: string | null) => {
    const dictionaryPaths: string[] = [];
    const push = (candidate: string | null | undefined) => {
      if (candidate && !dictionaryPaths.includes(candidate)) dictionaryPaths.push(candidate);
    };
    // Dictionaries a shader names, but only when a .ytd of that name is here.
    for (const shader of drawable?.shaderInfo ?? []) {
      for (const name of shader.names) {
        const file = current.textureFiles.find((entry) => entry.stem.toLowerCase() === name.toLowerCase());
        if (file) push(file.path);
      }
    }
    push(extra);
    push(source.path);
    push(current.textureFiles.find((f) => f.stem.toLowerCase() === stem.toLowerCase() && f.resource === resource)?.path);
    push(current.textureFiles.find((f) => f.stem.toLowerCase() === stem.toLowerCase())?.path);
    for (const candidate of textureCandidates(input).slice(0, 4)) push(candidate.path);

    const sources: PoolSource[] = [];
    if (embeddedNames.length > 0) sources.push({ dictionary: target, embedded: true, names: embeddedNames });
    for (const dictionaryPath of dictionaryPaths.slice(0, 8)) {
      const names = await namesOf(dictionaryPath);
      if (names.length > 0) sources.push({ dictionary: dictionaryPath, embedded: false, names });
    }
    const { pool, collisions } = buildPool(sources);
    const materials = assignMaterials({
      materials: typeof materialCount === "number" && materialCount > 0 ? materialCount : 1,
      pool,
      stem,
      shaderInfo: drawable?.shaderInfo,
    });
    const missing = materials.filter((binding) => !binding.texture).map((binding) => binding.reason);
    return { pool, materials, collisions, missing };
  };

  // Nothing matched by name: the texture is inside a dictionary called something
  // else. Look inside the resource's dictionaries first, then the rest of the
  // workspace, and take the one that actually holds a texture named after this
  // model.
  if (!source.path && embedded === 0) {
    const stem = path.basename(target, path.extname(target));
    const folder = path.dirname(target);
    const ordered = [
      ...current.textureFiles.filter((file) => path.dirname(file.path) === folder),
      ...current.textureFiles.filter((file) => file.resource === resource && path.dirname(file.path) !== folder),
      ...current.textureFiles.filter((file) => file.resource !== resource),
    ].slice(0, 400);
    const looked: { path: string; names: string[] | null }[] = [];
    for (const file of ordered) {
      looked.push({ path: file.path, names: await namesOf(file.path) });
      const hit = pickDictionaryByContent(looked, stem);
      if (hit) {
        const names = looked.find((entry) => entry.path === hit)?.names ?? [];
        const index = pickTextureIndex(stem, names);
        return {
          path: hit,
          source: "content",
          detail: `${path.basename(hit)} holds a texture called ${names[index] ?? stem}`,
          candidates,
          textureIndex: index,
          textureName: names[index] ?? null,
          set: await buildSet(hit),
        };
      }
    }
    // A resource that ships a single dictionary almost certainly means it for
    // its models, even when no texture is named after them.
    const only = current.textureFiles.filter((file) => file.resource === resource);
    if (only.length === 1) {
      const names = await namesOf(only[0].path);
      if (names.length > 0) {
        const index = pickTextureIndex(stem, names);
        return {
          path: only[0].path,
          source: "content",
          detail: `the only dictionary in ${resource}`,
          candidates,
          textureIndex: index,
          textureName: names[index] ?? null,
          set: await buildSet(only[0].path),
        };
      }
    }
  }

  if (!source.path) return { ...source, candidates, textureIndex: 0, textureName: null, set: await buildSet(null) };
  if (source.source === "embedded") {
    const index = pickTextureIndex(stem, embeddedNames);
    return { ...source, candidates, textureIndex: index, textureName: embeddedNames[index] ?? null, set: await buildSet(null) };
  }
  try {
    const dictionary = (await engine.request("info", { path: source.path })) as AssetInfo;
    const names =
      dictionary.kind === "textures"
        ? dictionary.textures.map((texture) => texture.name).filter((name): name is string => Boolean(name))
        : [];
    const index = pickTextureIndex(stem, names);
    return { ...source, candidates, textureIndex: index, textureName: names[index] ?? null, set: await buildSet(source.path) };
  } catch {
    return { ...source, candidates, textureIndex: 0, textureName: null, set: await buildSet(null) };
  }
});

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
