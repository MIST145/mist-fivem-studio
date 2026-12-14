// Reading a FiveM server folder: its resources, their manifests and the stream
// files the viewer can open. No Electron here, so the rules are testable.
import fs from "node:fs";
import path from "node:path";
import type { AssetFile, AssetKind, ResourceInfo, WorkspaceInfo } from "../shared/types";

const ASSET_KINDS: Record<string, AssetKind> = {
  ydr: "model",
  yft: "model",
  ydd: "model",
  ytd: "texture",
  ycd: "clip",
  ybn: "collision",
  ymap: "map",
  ytyp: "archetype",
};

/** The extensions the asset engine can read. */
export const READABLE_EXTENSIONS = ["ydr", "yft", "ydd", "ytd", "ycd"] as const;

/** FiveM's streaming budget: a single stream file over this is a memory warning. */
export const STREAM_MEMORY_LIMIT = 16 * 1024 * 1024;

const SKIP_DIRS = new Set(["node_modules", ".git", ".github", ".vscode", "dist", "build", ".cache"]);

export function assetKindOf(fileName: string): AssetKind {
  const ext = path.extname(fileName).slice(1).toLowerCase();
  return ASSET_KINDS[ext] ?? "unknown";
}

export function isReadableAsset(fileName: string): boolean {
  return (READABLE_EXTENSIONS as readonly string[]).includes(path.extname(fileName).slice(1).toLowerCase());
}

function walk(dir: string, depth: number, visit: (file: string, size: number) => void): void {
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (depth <= 0 || SKIP_DIRS.has(entry.name.toLowerCase())) continue;
      walk(full, depth - 1, visit);
    } else if (entry.isFile()) {
      let size = 0;
      try {
        size = fs.statSync(full).size;
      } catch {
        continue;
      }
      visit(full, size);
    }
  }
}

export interface ManifestInfo {
  kind: "fxmanifest" | "__resource";
  /** Files the manifest lists, as written. */
  files: string[];
  clientScripts: string[];
  serverScripts: string[];
  sharedScripts: string[];
  dataFiles: string[];
  game: string | null;
  fxVersion: string | null;
}

/** A quoted Lua string, single or double, with no escapes to speak of. */
const LUA_STRING = /["']([^"']+)["']/g;

function stringsIn(block: string): string[] {
  const out: string[] = [];
  for (const match of block.matchAll(LUA_STRING)) out.push(match[1]);
  return out;
}

/** The body of `name { ... }` or `name({ ... })`, when the manifest has it. */
function block(text: string, name: string): string | null {
  const pattern = new RegExp(`\\b${name}\\s*\\(?\\s*\\{`, "i");
  const match = pattern.exec(text);
  if (!match) return null;
  let depth = 0;
  const start = match.index + match[0].length - 1;
  for (let i = start; i < text.length; i++) {
    if (text[i] === "{") depth++;
    else if (text[i] === "}") {
      depth--;
      if (depth === 0) return text.slice(start + 1, i);
    }
  }
  return null;
}

function stringValue(text: string, name: string): string | null {
  const match = new RegExp(`\\b${name}\\s+["']([^"']+)["']`, "i").exec(text);
  return match ? match[1] : null;
}

/**
 * The parts of a manifest the studio reads. Both manifest dialects are
 * accepted: `files { "a.ydr" }` is the same as `files("a.ydr")` for our purpose.
 */
export function parseManifest(text: string, kind: "fxmanifest" | "__resource"): ManifestInfo {
  const stripComments = text.replace(/--\[\[[\s\S]*?\]\]/g, "").replace(/--[^\n]*/g, "");
  const list = (name: string): string[] => {
    const body = block(stripComments, name);
    if (body) return stringsIn(body);
    // The call form: files('a.ydr', 'b.ytd').
    const call = new RegExp(`\\b${name}\\s*\\(([^)]*)\\)`, "i").exec(stripComments);
    return call ? stringsIn(call[1]) : [];
  };
  // data_file takes a type and a path per statement, with no braces.
  const dataFiles: string[] = [];
  for (const match of stripComments.matchAll(/\bdata_file\s+["'][^"']+["']\s+["']([^"']+)["']/gi)) {
    dataFiles.push(match[1]);
  }
  return {
    kind,
    files: list("files"),
    clientScripts: list("client_scripts"),
    serverScripts: list("server_scripts"),
    sharedScripts: list("shared_scripts"),
    dataFiles,
    game: stringValue(stripComments, "game"),
    fxVersion: stringValue(stripComments, "fx_version"),
  };
}

function readManifest(dir: string): { info: ManifestInfo; missing: string[] } | null {
  for (const [file, kind] of [
    ["fxmanifest.lua", "fxmanifest"],
    ["__resource.lua", "__resource"],
  ] as const) {
    const full = path.join(dir, file);
    if (!fs.existsSync(full)) continue;
    let text = "";
    try {
      text = fs.readFileSync(full, "utf8");
    } catch {
      return null;
    }
    const info = parseManifest(text, kind);
    // Only plain relative entries can be checked on disk; `@resource/x` and
    // globs are resolved by FiveM, not by us.
    const missing = [...info.files, ...info.clientScripts, ...info.serverScripts, ...info.sharedScripts]
      .filter((entry) => !entry.startsWith("@") && !entry.includes("*"))
      .filter((entry) => !fs.existsSync(path.join(dir, entry)));
    return { info, missing };
  }
  return null;
}

function assetsIn(resourceDir: string, root: string): AssetFile[] {
  const out: AssetFile[] = [];
  walk(resourceDir, 6, (file, size) => {
    const ext = path.extname(file).slice(1).toLowerCase();
    if (!ext || !(ext in ASSET_KINDS)) return;
    const relPath = path.relative(root, file).split(path.sep).join("/");
    const inResource = path.relative(resourceDir, file).split(path.sep).join("/");
    out.push({
      relPath,
      path: file,
      name: path.basename(file),
      ext,
      kind: assetKindOf(file),
      bytes: size,
      streamed: inResource.toLowerCase().startsWith("stream/"),
    });
  });
  return out.sort((a, b) => a.relPath.localeCompare(b.relPath));
}

const MANIFESTS = new Set(["fxmanifest.lua", "__resource.lua"]);

function countScripts(dir: string): number {
  let count = 0;
  walk(dir, 4, (file) => {
    const name = path.basename(file).toLowerCase();
    if (name.endsWith(".lua") && !MANIFESTS.has(name)) count++;
  });
  return count;
}

/** Every resource under `root`: a folder with a manifest is one. */
export function scanWorkspace(root: string): WorkspaceInfo {
  const resources: ResourceInfo[] = [];
  const visit = (dir: string, depth: number): void => {
    if (depth < 0) return;
    const manifest = readManifest(dir);
    if (manifest) {
      resources.push({
        name: path.basename(dir),
        path: dir,
        relPath: path.relative(root, dir).split(path.sep).join("/") || ".",
        manifest: manifest.info.kind,
        assets: assetsIn(dir, root),
        missing: manifest.missing,
        scriptFiles: countScripts(dir),
      });
      // A resource can hold others (a bundle folder); keep walking inside.
    }
    let entries: fs.Dirent[] = [];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      if (SKIP_DIRS.has(entry.name.toLowerCase())) continue;
      if (manifest && entry.name.toLowerCase() === "stream") continue;
      visit(path.join(dir, entry.name), depth - 1);
    }
  };
  visit(root, 3);

  const assets = resources.flatMap((r) => r.assets);
  assets.sort((a, b) => a.relPath.localeCompare(b.relPath));
  // The texture dictionaries and map types the viewer resolves against, kept
  // as lists so a lookup never has to walk the disk again.
  const textureFiles: { path: string; stem: string; resource: string }[] = [];
  const typeFiles: { path: string; resource: string }[] = [];
  for (const resource of resources) {
    for (const asset of resource.assets) {
      if (asset.ext === "ytd") {
        textureFiles.push({
          path: asset.path,
          stem: path.basename(asset.path, path.extname(asset.path)),
          resource: resource.name,
        });
      } else if (asset.ext === "ytyp") {
        typeFiles.push({ path: asset.path, resource: resource.name });
      }
    }
  }
  return {
    root,
    name: path.basename(root),
    resources: resources.sort((a, b) => a.name.localeCompare(b.name)),
    assets,
    textureFiles,
    typeFiles,
    totalBytes: assets.reduce((sum, a) => sum + a.bytes, 0),
    assetBytes: assets.reduce((sum, a) => sum + a.bytes, 0),
    scannedAt: Date.now(),
  };
}

/** Keeps a request from reading outside the folder the user opened. */
export function isInside(root: string, candidate: string): boolean {
  const relative = path.relative(path.resolve(root), path.resolve(candidate));
  return relative !== "" && !relative.startsWith("..") && !path.isAbsolute(relative);
}
