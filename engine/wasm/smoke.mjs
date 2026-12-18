// Loads the WebAssembly engine the way the Android WebView will, and asks it the
// same questions the desktop app asks the binary.
import { readFile } from "node:fs/promises";
import path from "node:path";

const [, , wasmPath, ...files] = process.argv;
const module = await WebAssembly.instantiate(await readFile(wasmPath), {});
const api = module.instance.exports;
const encoder = new TextEncoder();
const decoder = new TextDecoder();

function load(bytes) {
  const pointer = api.mist_alloc(bytes.length);
  new Uint8Array(api.memory.buffer, pointer, bytes.length).set(bytes);
  api.mist_set_file(pointer, bytes.length);
}

function call(request) {
  const json = encoder.encode(JSON.stringify(request));
  const pointer = api.mist_alloc(json.length);
  new Uint8Array(api.memory.buffer, pointer, json.length).set(json);
  const result = api.mist_op(pointer, json.length);
  const length = new DataView(api.memory.buffer).getUint32(result, true);
  return JSON.parse(decoder.decode(new Uint8Array(api.memory.buffer, result + 4, length)));
}

for (const file of files) {
  const name = path.basename(file);
  load(await readFile(file));
  const info = call({ op: "info", path: name });
  if (!info.ok) {
    console.log(`${name}: error ${info.error}`);
    continue;
  }
  const kind = info.result.kind;
  if (kind === "model") {
    const drawable = info.result.drawables[0];
    const mesh = call({ op: "mesh", path: name });
    console.log(
      `${name}: model, ${info.result.drawables.length} drawable(s), textures ` +
        `[${(drawable.textures ?? []).map((t) => t.name).join(", ")}], ` +
        `mesh ${mesh.ok ? `${mesh.result.triangles} tris, ${mesh.result.submeshes.length} submesh(es)` : `error ${mesh.error}`}`,
    );
  } else if (kind === "textures") {
    const texture = call({ op: "texture", path: name, index: 0 });
    console.log(
      `${name}: textures, ${info.result.textures.length} in the dictionary, ` +
        `first ${info.result.textures[0].name} ${info.result.textures[0].width}x${info.result.textures[0].height} ` +
        `${info.result.textures[0].format}, decoded ${texture.ok ? `${texture.result.width}x${texture.result.height} rgba` : `error ${texture.error}`}`,
    );
  } else {
    console.log(`${name}: ${kind}`);
  }
}
