// Turning the engine's answers into the typed arrays the renderer wants.
import type { MeshPayload, PosePayload, TexturePayload } from "../shared/types";

export function bytesOf(base64: string): Uint8Array {
  if (!base64) return new Uint8Array(0);
  const binary = atob(base64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
  return out;
}

export function floatsOf(base64: string): Float32Array {
  const bytes = bytesOf(base64);
  return new Float32Array(bytes.buffer, bytes.byteOffset, bytes.byteLength / 4);
}

export function uintsOf(base64: string): Uint32Array {
  const bytes = bytesOf(base64);
  return new Uint32Array(bytes.buffer, bytes.byteOffset, bytes.byteLength / 4);
}

export interface DecodedMesh {
  positions: Float32Array;
  normals: Float32Array;
  uvs: Float32Array;
  indices: Uint32Array;
  submeshes: MeshPayload["submeshes"];
  vertices: number;
  triangles: number;
  skipped: number;
  layout: MeshPayload["layout"];
  bounds: MeshPayload["bounds"];
  name: string | null;
}

export function decodeMesh(mesh: MeshPayload): DecodedMesh {
  return {
    positions: floatsOf(mesh.positions),
    normals: floatsOf(mesh.normals),
    uvs: floatsOf(mesh.uvs),
    indices: uintsOf(mesh.indices),
    submeshes: mesh.submeshes,
    vertices: mesh.vertices,
    triangles: mesh.triangles,
    skipped: mesh.skipped,
    layout: mesh.layout,
    bounds: mesh.bounds,
    name: mesh.name,
  };
}

export interface DecodedTexture {
  width: number;
  height: number;
  /** RGBA8 pixels; the buffer is a plain ArrayBuffer, as ImageData wants. */
  rgba: Uint8ClampedArray<ArrayBuffer>;
  format: string;
  level: number;
  name: string | null;
}

export function decodeTexture(texture: TexturePayload): DecodedTexture {
  const bytes = bytesOf(texture.rgba);
  const rgba = new Uint8ClampedArray(bytes.byteLength);
  rgba.set(bytes);
  return {
    width: texture.width,
    height: texture.height,
    rgba,
    format: texture.format,
    level: texture.level,
    name: texture.name,
  };
}

export interface DecodedPose {
  kind: "pose" | "notPed";
  seconds: number;
  frames: number;
  joints: number;
  lines: [number, number][];
  positions: Float32Array;
  matched: number;
  total: number;
  skipped: number;
}

export function decodePose(pose: PosePayload): DecodedPose {
  return {
    kind: pose.kind,
    seconds: pose.seconds ?? 0,
    frames: pose.frames ?? 0,
    joints: pose.joints ?? 0,
    lines: pose.lines ?? [],
    positions: floatsOf(pose.positions ?? ""),
    matched: pose.matched ?? 0,
    total: pose.total ?? 0,
    skipped: pose.skipped ?? 0,
  };
}

/** 1.4 MiB -> "1.4 MiB". */
export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return "—";
  if (bytes < 1024) return `${bytes} B`;
  const units = ["KiB", "MiB", "GiB"];
  let value = bytes / 1024;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit++;
  }
  return `${value < 10 ? value.toFixed(1) : Math.round(value)} ${units[unit]}`;
}

/** 12_345 -> "12,345". */
export function formatCount(value: number): string {
  return value.toLocaleString("en-US");
}

/** `1 model`, `3 models`: a count with its noun in the right number. */
export function plural(value: number, one: string, many: string): string {
  return `${formatCount(value)} ${value === 1 ? one : many}`;
}
