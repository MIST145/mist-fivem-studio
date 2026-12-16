// Types shared by the main process, the preload bridge and the renderer.

export type AssetKind = "model" | "texture" | "clip" | "collision" | "map" | "archetype" | "unknown";

export interface AssetFile {
  /** Path inside the workspace, with forward slashes. */
  relPath: string;
  path: string;
  name: string;
  ext: string;
  kind: AssetKind;
  bytes: number;
  /** Inside the resource's stream/ folder. */
  streamed: boolean;
}

export interface ResourceInfo {
  name: string;
  path: string;
  relPath: string;
  manifest: "fxmanifest" | "__resource" | null;
  assets: AssetFile[];
  /** Files the manifest lists that are not on disk. */
  missing: string[];
  scriptFiles: number;
}

/** One archetype from a `.ytyp`, with the file it came from. */
export interface ArchetypeRef {
  name: string;
  assetName: string | null;
  textureDictionary: string | null;
  clipDictionary: string | null;
  drawableDictionary: string | null;
  assetType: string;
  file: string;
  resource: string;
}

/** Where a model's textures came from, and which `.ytd` to read. */
export interface TextureSource {
  path: string | null;
  source: "embedded" | "sibling" | "archetype" | "workspace" | "content" | "none";
  detail: string;
  archetype?: string;
  dictionary?: string;
}

/** A texture dictionary the picker can offer. */
export interface TextureCandidate {
  path: string;
  name: string;
  source: TextureSource["source"];
  textures: number;
}

export interface ResolvedTexture extends TextureSource {
  candidates: TextureCandidate[];
  textureIndex: number;
  textureName: string | null;
  /** Every texture the model can draw from, and what each material draws with. */
  set: TextureSet | null;
}

/** One texture, and the dictionary it came out of. */
export interface TextureRef {
  name: string;
  dictionary: string;
  index: number;
  embedded: boolean;
}

/** What one material draws with, and why. */
export interface MaterialBinding {
  material: number;
  texture: TextureRef | null;
  normal: TextureRef | null;
  reason: string;
}

export interface TextureSet {
  pool: TextureRef[];
  materials: MaterialBinding[];
  collisions: { name: string; kept: string; dropped: string }[];
  missing: string[];
}

export interface WorkspaceInfo {
  root: string;
  name: string;
  resources: ResourceInfo[];
  assets: AssetFile[];
  /** Every `.ytd` in the workspace, for the texture picker. */
  textureFiles: { path: string; stem: string; resource: string }[];
  /** Every `.ytyp` in the workspace. */
  typeFiles: { path: string; resource: string }[];
  totalBytes: number;
  assetBytes: number;
  scannedAt: number;
}

export interface ArchetypeInfo {
  name: string;
  assetName: string | null;
  textureDictionary: string | null;
  clipDictionary: string | null;
  drawableDictionary: string | null;
  assetType: string;
  lodDistance: number | null;
}

export interface TextureInfo {
  name: string | null;
  width: number;
  height: number;
  format: string;
  levels: number;
  bytes: number | null;
  decodable: boolean;
}

export interface LodInfo {
  models: number;
  geometries: number;
  vertices: number;
  triangles: number;
}

export interface DrawableInfo {
  name: string | null;
  lods: (LodInfo | null)[];
  bounds: { min: [number, number, number]; max: [number, number, number] };
  shaders: number;
  /** One entry per shader: its name, the embedded textures it points at, and the
   *  texture names it refers to. */
  shaderInfo?: { name: string | null; textures: number[]; names: string[] }[];
  textures: TextureInfo[];
}

export interface ClipInfo {
  name: string | null;
  hash: number;
  seconds: number | null;
  parts: number;
}

export type AssetInfo =
  | { kind: "model"; version: number; fileBytes: number; drawables: DrawableInfo[] }
  | { kind: "textures"; version: number; fileBytes: number; textures: TextureInfo[] }
  | { kind: "clips"; version: number; fileBytes: number; clips: ClipInfo[] }
  | {
      kind: "archetypes";
      fileBytes: number;
      format: "xml" | "binary";
      types: string | null;
      archetypes: ArchetypeInfo[];
    }
  | { kind: "escrow" | "empty" | "xml" | "unknown" | "unreadable"; reason?: string };

export interface SubMeshInfo {
  material: number;
  indexStart: number;
  indexCount: number;
  vertices: number;
}

export interface MeshPayload {
  name: string | null;
  layout: "positions" | "position+uv" | "position+normal" | "position+normal+uv";
  vertices: number;
  triangles: number;
  /** Base64 of little-endian f32 triples. */
  positions: string;
  normals: string;
  uvs: string;
  /** Base64 of little-endian u32 triples. */
  indices: string;
  submeshes: SubMeshInfo[];
  skipped: number;
  bounds: { min: [number, number, number]; max: [number, number, number] } | null;
}

export interface TexturePayload {
  name: string | null;
  width: number;
  height: number;
  format: string;
  level: number;
  levels: number;
  /** Base64 of RGBA8 pixels, top row first. */
  rgba: string;
}

export interface PosePayload {
  kind: "pose" | "notPed";
  seconds?: number;
  frames?: number;
  joints?: number;
  lines?: [number, number][];
  positions?: string;
  matched?: number;
  total?: number;
  skipped?: number;
}

export interface GlbResult {
  path: string;
  bytes: number;
  triangles: number;
  vertices: number;
  materials: number;
  textures: number;
  skippedTextures: { name: string | null; reason: string }[];
}

export type Severity = "error" | "warning" | "info";

export interface Finding {
  severity: Severity;
  rule: string;
  message: string;
  /** Path inside the workspace, when the finding is about one file. */
  relPath?: string;
  resource?: string;
}

export interface AuditReport {
  root: string;
  findings: Finding[];
  counts: { error: number; warning: number; info: number };
  filesScanned: number;
  bytesScanned: number;
  checkedAt: number;
}

export interface EngineStatus {
  running: boolean;
  version: string | null;
  path: string;
  error: string | null;
}

/** What the preload bridge gives the page. */
/** One prop the photographer will render. */
export interface PhotoTarget {
  name: string;
  path: string;
  relPath: string;
  drawable: number;
  lod: number;
  archetype: string | null;
  textureDictionary: string | null;
}

export interface PhotoSkip {
  name: string;
  reason: string;
}

export interface PhotoOptions {
  outDir: string;
  size: number;
  scope: "props" | "models";
}

export interface PhotoReport {
  outDir: string;
  written: number;
  failed: PhotoSkip[];
  skipped: PhotoSkip[];
  index: string;
  seconds: number;
  cancelled: boolean;
}

export interface PhotoProgress {
  done: number;
  total: number;
  name: string;
  photo: string;
}

export interface MistApi {
  pickWorkspace(): Promise<WorkspaceInfo | null>;
  openWorkspace(root: string): Promise<WorkspaceInfo>;
  currentWorkspace(): Promise<WorkspaceInfo | null>;
  assetInfo(path: string): Promise<AssetInfo>;
  assetMesh(path: string, drawable: number, lod: number): Promise<MeshPayload>;
  assetTexture(path: string, index: number, drawable?: number): Promise<TexturePayload>;
  assetPose(path: string, clip: number): Promise<PosePayload>;
  exportGlb(path: string, drawable: number, lod: number): Promise<GlbResult | null>;
  audit(root?: string): Promise<AuditReport>;
  archetypes(): Promise<ArchetypeRef[]>;
  texturesFor(assetPath: string, drawable?: number, materials?: number): Promise<ResolvedTexture>;
  engineStatus(): Promise<EngineStatus>;
  openExternal(url: string): Promise<void>;
  revealInFolder(path: string): Promise<void>;
  /** A file to open on start, from `MIST_SMOKE_ASSET` (diagnostics only). */
  startAsset(): Promise<string | null>;
  photos(options: PhotoOptions): Promise<PhotoReport>;
  cancelPhotos(): Promise<void>;
  choosePhotoFolder(): Promise<string | null>;
  onPhotoProgress(handler: (progress: PhotoProgress) => void): () => void;
  /** Photo mode only: the prop to draw, and the answers back to the main process. */
  onPhotoLoad(handler: (target: PhotoTarget) => void): () => void;
  photoFrame(dataUrl: string): void;
  photoFailed(reason: string): void;
  onMenu(action: string, handler: () => void): () => void;
}
