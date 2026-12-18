// The same interface the Electron build exposes, implemented in the page.
//
// Files come from the browser's folder picker instead of a server path, and the
// engine runs as WebAssembly. Everything the viewer needs is here; the desktop
// only extras (prop photography, glTF export, the stream audit) say plainly that
// this build does not have them rather than pretending.
import type {
  ArchetypeRef,
  AssetFile,
  AuditReport,
  EngineStatus,
  GlbResult,
  MeshPayload,
  MistApi,
  PhotoOptions,
  PhotoProgress,
  PhotoReport,
  PosePayload,
  ResolvedTexture,
  TexturePayload,
  WorkspaceInfo,
} from "../../shared/types";
import { assignMaterials, buildPool, pickTextureIndex, resolveTexture, textureCandidates, type PoolSource } from "../../electron/textures";
import { WasmEngine } from "./wasm";

const KINDS: Record<string, AssetFile["kind"]> = {
  ydr: "model",
  yft: "model",
  ydd: "model",
  ytd: "texture",
  ycd: "clip",
  ytyp: "archetype",
};

interface Entry {
  file: File;
  relPath: string;
}

function relPathOf(file: File): string {
  const relative = (file as File & { webkitRelativePath?: string }).webkitRelativePath;
  return (relative && relative.length > 0 ? relative : file.name).replace(/\\/g, "/");
}

/** Ask for a folder, and read the stream files inside it. */
function pickFolder(): Promise<File[]> {
  return new Promise((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.multiple = true;
    input.setAttribute("webkitdirectory", "true");
    input.style.display = "none";
    document.body.appendChild(input);
    input.addEventListener("change", () => {
      resolve(Array.from(input.files ?? []));
      input.remove();
    });
    input.addEventListener("cancel", () => {
      resolve([]);
      input.remove();
    });
    input.click();
  });
}

export async function createWebApi(): Promise<MistApi> {
  const engine = await WasmEngine.load();
  let workspace: WorkspaceInfo | null = null;
  const files = new Map<string, Entry>();

  const bytesOf = async (path: string): Promise<Uint8Array> => {
    const entry = files.get(path);
    if (!entry) throw new Error(`${path} is not in the folder that was opened`);
    return new Uint8Array(await entry.file.arrayBuffer());
  };

  const namesOf = async (path: string): Promise<string[]> => {
    try {
      const info = await engine.info(await bytesOf(path), path);
      return info.kind === "textures"
        ? info.textures.map((texture) => texture.name).filter((name): name is string => Boolean(name))
        : [];
    } catch {
      return [];
    }
  };

  const openFrom = (chosen: File[]): WorkspaceInfo => {
    files.clear();
    const assets: AssetFile[] = [];
    for (const file of chosen) {
      const relPath = relPathOf(file);
      const ext = (relPath.split(".").pop() ?? "").toLowerCase();
      const kind = KINDS[ext];
      if (!kind) continue;
      const path = relPath;
      files.set(path, { file, relPath });
      assets.push({
        relPath,
        path,
        name: relPath.split("/").pop() ?? relPath,
        ext,
        kind,
        bytes: file.size,
        streamed: /\/stream\//i.test(relPath),
      });
    }
    const resources = new Map<string, AssetFile[]>();
    for (const asset of assets) {
      const resource = asset.relPath.split("/")[0] ?? "";
      resources.set(resource, [...(resources.get(resource) ?? []), asset]);
    }
    const textureFiles = assets
      .filter((asset) => asset.ext === "ytd")
      .map((asset) => ({
        path: asset.path,
        stem: asset.name.replace(/\.ytd$/i, ""),
        resource: asset.relPath.split("/")[0] ?? "",
      }));
    workspace = {
      root: assets[0]?.relPath.split("/")[0] ?? "folder",
      name: assets[0]?.relPath.split("/")[0] ?? "folder",
      resources: [...resources].map(([name, list]) => ({
        name,
        path: name,
        assets: list.length,
        streamed: list.filter((asset) => asset.streamed).length,
        hasManifest: true,
      })),
      assets,
      textureFiles,
      typeFiles: assets
        .filter((asset) => asset.ext === "ytyp")
        .map((asset) => ({ path: asset.path, resource: asset.relPath.split("/")[0] ?? "" })),
      bytes: assets.reduce((sum, asset) => sum + asset.bytes, 0),
      totalBytes: assets.reduce((sum, asset) => sum + asset.bytes, 0),
      assetBytes: assets.reduce((sum, asset) => sum + asset.bytes, 0),
      scannedAt: Date.now(),
    } as unknown as WorkspaceInfo;
    return workspace;
  };

  const archetypes = async (): Promise<ArchetypeRef[]> => {
    const found: ArchetypeRef[] = [];
    for (const asset of workspace?.assets.filter((entry) => entry.ext === "ytyp") ?? []) {
      try {
        const info = await engine.info(await bytesOf(asset.path), asset.path);
        if (info.kind !== "archetypes") continue;
        for (const archetype of info.archetypes) {
          found.push({
            ...archetype,
            resource: asset.relPath.split("/")[0] ?? "",
          } as unknown as ArchetypeRef);
        }
      } catch {
        // A map types file that cannot be read leaves the archetypes it holds
        // unknown, which the texture resolver already handles.
      }
    }
    return found;
  };

  const unavailable = (what: string) => () => Promise.reject(new Error(`${what} is not available in the Android build`));

  return {
    async pickWorkspace() {
      const chosen = await pickFolder();
      if (chosen.length === 0) return null;
      return openFrom(chosen);
    },
    async openWorkspace() {
      if (!workspace) throw new Error("open a folder first");
      return workspace;
    },
    async currentWorkspace() {
      return workspace;
    },
    async assetInfo(path: string) {
      return engine.info(await bytesOf(path), path);
    },
    async assetMesh(path: string, drawable: number, lod: number): Promise<MeshPayload> {
      return engine.mesh(await bytesOf(path), path, drawable, lod);
    },
    async assetTexture(path: string, index: number, drawable?: number): Promise<TexturePayload> {
      return engine.texture(await bytesOf(path), path, index, drawable);
    },
    async texturesFor(assetPath: string, drawableIndex = 0, materials = 1): Promise<ResolvedTexture> {
      const info = await engine.info(await bytesOf(assetPath), assetPath);
      const drawable = info.kind === "model" ? info.drawables[drawableIndex] : undefined;
      const embeddedNames = (drawable?.textures ?? [])
        .map((texture) => texture.name)
        .filter((name): name is string => Boolean(name));
      const asset = workspace?.assets.find((entry) => entry.path === assetPath);
      const resource = asset?.relPath.split("/")[0] ?? "";
      const textureFiles = workspace?.textureFiles ?? [];
      const input = {
        assetPath,
        embedded: embeddedNames.length,
        resource,
        textureFiles,
        archetypes: await archetypes(),
      };
      const source = resolveTexture(input);
      const stem = assetPath.split("/").pop()?.replace(/\.[^.]+$/, "") ?? assetPath;
      const candidates: ResolvedTexture["candidates"] = [];
      for (const candidate of textureCandidates(input).slice(0, 12)) {
        candidates.push({
          path: candidate.path,
          name: candidate.name,
          source: candidate.source,
          textures: (await namesOf(candidate.path)).length,
        });
      }
      const sources: PoolSource[] = [];
      if (embeddedNames.length > 0) sources.push({ dictionary: assetPath, embedded: true, names: embeddedNames });
      for (const shader of drawable?.shaderInfo ?? []) {
        for (const name of shader.names) {
          const file = textureFiles.find((entry) => entry.stem.toLowerCase() === name.toLowerCase());
          if (file) sources.push({ dictionary: file.path, embedded: false, names: await namesOf(file.path) });
        }
      }
      if (source.path && source.source !== "embedded") {
        sources.push({ dictionary: source.path, embedded: false, names: await namesOf(source.path) });
      }
      const { pool, collisions } = buildPool(sources);
      const bindings = assignMaterials({ materials, pool, stem, shaderInfo: drawable?.shaderInfo });
      const set = {
        pool,
        collisions,
        materials: bindings,
        missing: bindings.filter((binding) => !binding.texture).map((binding) => binding.reason),
      };
      const chosen = source.source === "embedded" ? embeddedNames : pool.map((entry) => entry.name);
      const index = pickTextureIndex(stem, chosen);
      return {
        ...source,
        candidates,
        textureIndex: index,
        textureName: chosen[index] ?? null,
        set,
      };
    },
    async archetypes() {
      return archetypes();
    },
    async engineStatus(): Promise<EngineStatus> {
      // No separate process to report on: the engine is the module in this page.
      return { ok: true, version: "1.3.0", path: "WebAssembly", source: "web" } as unknown as EngineStatus;
    },
    async startAsset() {
      return null;
    },
    async openExternal(url: string) {
      window.open(url, "_blank", "noopener");
    },
    async revealInFolder() {
      throw new Error("the Android build has no file manager to reveal a file in");
    },
    exportGlb: unavailable("glTF export") as unknown as MistApi["exportGlb"],
    audit: unavailable("The stream audit") as unknown as MistApi["audit"],
    assetPose: unavailable("Clip playback") as unknown as MistApi["assetPose"],
    photos: unavailable("Prop photography") as unknown as MistApi["photos"],
    async cancelPhotos() {},
    async choosePhotoFolder() {
      return null;
    },
    onPhotoProgress() {
      return () => {};
    },
    onPhotoLoad() {
      return () => {};
    },
    photoFrame() {},
    photoFailed() {},
    onMenu() {
      return () => {};
    },
  } as MistApi;
}

export type { AuditReport, PhotoOptions, PhotoProgress, PhotoReport, GlbResult, PosePayload };
