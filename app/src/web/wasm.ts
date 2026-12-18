// The asset engine, running inside the page.
//
// The Windows build spawns a binary and talks to it over stdin. There is no such
// thing on Android, so the same operations are compiled to WebAssembly and called
// here: hand over the bytes of the file under inspection, ask one question, read
// one JSON answer. The answers come from the same Rust code either way.
import type { AssetInfo, MeshPayload, TexturePayload } from "../../shared/types";

interface EngineExports {
  memory: WebAssembly.Memory;
  mist_alloc(length: number): number;
  mist_set_file(pointer: number, length: number): void;
  mist_op(pointer: number, length: number): number;
}

const encoder = new TextEncoder();
const decoder = new TextDecoder();

export class WasmEngine {
  private constructor(private readonly exports: EngineExports) {}

  static async load(url = "mist-asset-engine.wasm"): Promise<WasmEngine> {
    const response = await fetch(url);
    if (!response.ok) throw new Error(`the engine module could not be fetched (${response.status})`);
    const module = await WebAssembly.instantiate(await response.arrayBuffer(), {});
    return new WasmEngine(module.instance.exports as unknown as EngineExports);
  }

  /** Ask one question about `bytes`, as if it were the file at `path`. */
  request<T>(bytes: ArrayBuffer | Uint8Array, request: Record<string, unknown>): T {
    const file = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    const filePointer = this.exports.mist_alloc(file.length);
    new Uint8Array(this.exports.memory.buffer, filePointer, file.length).set(file);
    this.exports.mist_set_file(filePointer, file.length);

    const json = encoder.encode(JSON.stringify(request));
    const pointer = this.exports.mist_alloc(json.length);
    new Uint8Array(this.exports.memory.buffer, pointer, json.length).set(json);
    const result = this.exports.mist_op(pointer, json.length);
    const length = new DataView(this.exports.memory.buffer).getUint32(result, true);
    const text = decoder.decode(new Uint8Array(this.exports.memory.buffer, result + 4, length));
    const answer = JSON.parse(text) as { ok: boolean; result?: T; error?: string };
    if (!answer.ok) throw new Error(answer.error ?? "the engine refused the request");
    return answer.result as T;
  }

  info(bytes: ArrayBuffer | Uint8Array, path: string): AssetInfo {
    return this.request<AssetInfo>(bytes, { op: "info", path });
  }

  mesh(bytes: ArrayBuffer | Uint8Array, path: string, drawable: number, lod: number): MeshPayload {
    return this.request<MeshPayload>(bytes, { op: "mesh", path, drawable, lod });
  }

  texture(bytes: ArrayBuffer | Uint8Array, path: string, index: number, drawable?: number): TexturePayload {
    return this.request<TexturePayload>(bytes, { op: "texture", path, index, drawable });
  }
}
