## MIST FiveM Studio v1.0.1

A Windows workspace for FiveM developers with a real GTA V asset viewer: `.ydr`,
`.yft`, `.ydd`, `.ytd` and `.ycd` files are decoded from their binary form and drawn
with three.js. Nothing in the viewer is simulated: the geometry comes from the
vertex and index buffers in the file, the textures from the file's own DXT blocks,
and the clips from the file's animation channels.

### Downloads

| file | what it is |
|---|---|
| `MIST-FiveM-Studio-Setup-1.0.1.exe` | Windows x64 installer (choose the folder, desktop and Start menu shortcuts) |
| `MIST-FiveM-Studio-1.0.1-portable.exe` | Windows x64 portable build, no installation |

### What it does

- **Workspace**: open a server folder, every resource is found through its
  `fxmanifest.lua` or `__resource.lua`, with its streamed assets, sizes and scripts.
- **Model viewer**: LOD switching, drawable switching, texture switching, wireframe,
  grid, real bounds framing, triangle and vertex counts, and the vertex layout it
  managed to read.
- **Texture viewer**: decoded pixels, mip sizes, format, and the whole dictionary.
- **Clip viewer**: clip names, lengths, parts, and ped clips played on the freemode
  skeleton.
- **Stream audit**: files over the memory budget, names streamed twice, duplicates
  inside one resource, manifest entries missing on disk, empty files, upper-case
  stream names, clips in `stream/`, assets the viewer cannot open.
- **glTF export**: any model as `.glb` with its textures embedded as PNG.

### Changes since v1.0.0

- Status bar counts read `1 model · 1 texture dictionary · 1 clip dictionary`.
- The smoke test now records the window's own text, not only a screenshot.
- `PROJECT_STATUS.md` ships in the tagged tree.

### Known limitations

Retail GTA V files are not part of this repository or its CI, so the readers are
verified against fixtures built byte by byte and against the upstream project's
record offsets, which were proven on retail files. BC7 textures, Gen9 resources,
shader parameter names and skinned model playback are not implemented yet; the full
list is in `PROJECT_STATUS.md`. The builds are unsigned, so Windows SmartScreen may
ask once.

Licences and notices: `LICENSE`, `THIRD_PARTY_NOTICES.md`. Parts of the asset engine
are derived from [cfx-lua-ls](https://github.com/TGIANN/cfx-lua-ls) (MIT).
