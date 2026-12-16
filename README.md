<p align="center"><img src="app/build/icon-banner.png" width="1920" alt="1080"></p>

<h1 align="center">MIST FiveM Studio</h1>

<p align="center">
  <b>A Windows workspace and real asset viewer for FiveM development.</b><br>
  Opens your server folder, reads YDR, YFT, YDD, YTD and YCD stream files itself,
  and shows the geometry, textures and clips that are actually inside them.
</p>

<p align="center">
  <a href="https://github.com/MIST145/mist-fivem-studio/releases/latest">Download</a> ·
  <a href="#what-it-does">Features</a> ·
  <a href="#how-it-reads-a-file">How it works</a> ·
  <a href="PROJECT_STATUS.md">Status</a> ·
  <a href="#build-it-yourself">Build</a>
</p>

![The studio on start](docs/screenshot-start.png)

![A model open in the viewer: real geometry, its own texture, engine connected](docs/screenshot-model.png)

![A prop opened from its archetype: the texture dictionary comes from the ytyp](docs/screenshot-props.png)

## What it does

**Your server, in one window.** Point the studio at a FiveM server folder. It finds
every resource by its `fxmanifest.lua` (or `__resource.lua`), lists the stream
files inside them with their sizes, and keeps the tree filtered as you type.

**Real models, not previews.** A `.ydr`, `.yft` or `.ydd` opens as the mesh the file
contains: every LOD, every geometry, decoded from the vertex and index buffers with
the file's own counts. Normals and UVs are read from the vertex declaration, and the
declaration is only trusted when the element sizes it describes add up exactly to the
vertex stride, so a file whose layout cannot be confirmed is shown as flat geometry
rather than with invented texture coordinates.

**Textures found, not guessed.** A model draws from its own embedded dictionary when
it has one. When it does not, the studio follows the archetype in the workspace's
`.ytyp` (`prop_bench` → `props_shared.ytd`), then a `.ytd` beside the file, then one
elsewhere in the workspace, and says which of those it used under the viewport. The
picker lists every candidate, so a wrong guess is one click from right.

**Textures that are not named after the model.** A dictionary is taken from the
archetype when the `.ytyp` names one, then from a `.ytd` beside the model, then by
opening the resource's dictionaries and taking the one that actually holds a texture
named after the model. Layouts differ between resources, and the studio reads the
files instead of assuming one shape.

**Prop photography.** One click renders every prop to PNG: framed to its own
bounds from three-quarters, textured with the dictionary it resolves to, plus an
`index.json` and `index.csv` naming each file, its archetype and its dictionary.
A shoot runs in a window of its own, reports progress, and can be stopped; the
photos are the viewer's own pixels, read back from its canvas, not a screen grab.

**Props by name.** `.ytyp` files are read in both forms in the wild: the XML meta
FiveM loads and the binary resource the game archives hold. The Props list shows
every archetype with its asset type and texture dictionary, and opens the drawable
it names.

**Real textures.** `.ytd` dictionaries are decoded from BC1 (DXT1), BC2 (DXT3), BC3
(DXT5), BC4 (ATI1), BC5 (ATI2) and the uncompressed `D3DFORMAT`s to RGBA, at the
largest mip level up to 1024 px. The same decoder feeds the model view, so a model
is drawn with its own embedded art.

**Clips.** `.ycd` dictionaries list their clips with lengths and part counts, and a
ped clip plays on the freemode skeleton as a stick figure: bone positions per frame,
computed from the animation channels.

**glTF export.** Any LOD of any drawable exports to a `.glb` with its textures
embedded as PNG, in glTF's Y-up space, ready for Blender, a web viewer or a
three.js scene.

**Stream audit.** One command checks the things that cost a server frames and
downloads: files over FiveM's 16 MiB stream budget, the same file name streamed by
two resources, duplicates inside one resource, manifest entries that are not on
disk, empty files, upper-case stream names, and clip dictionaries sitting in
`stream/` where they are dead weight.

**Nothing leaves your machine.** There is no telemetry, no account and no network
call. Files are read by a local engine process; encrypted (Asset Escrow) files are
named and never read.

## Download

Windows 10/11, x64. Take either file from the
[latest release](https://github.com/MIST145/mist-fivem-studio/releases/latest):

| file | what it is |
|---|---|
| `MIST-FiveM-Studio-Setup-<version>.exe` | installer, per-user, choose the folder, desktop shortcut |
| `MIST-FiveM-Studio-<version>-portable.exe` | single executable, no installation |

The builds are unsigned, so Windows SmartScreen may ask for confirmation the first
time.

## How it reads a file

```
app/ (Electron + React + TypeScript + three.js)
  │  typed IPC, every path checked against the folder you opened
  ▼
mist-asset-engine.exe (Rust, shipped beside the app)
  │  one JSON request per line, one answer per line
  ▼
mist-asset-core (Rust)
  RSC7 container → pages → drawable / texture / clip readers
```

The Rust engine does all binary parsing: it inflates the two page blocks of an
`RSC7` resource, walks the drawable and texture records with bounds-checked pointer
reads, decodes vertex buffers, block-compressed pixels and animation channels, and
writes glTF. The Electron main process owns the engine process and the file system;
the page never touches either directly. Parsing therefore never blocks the UI, and a
damaged file returns an error instead of taking the window down with it.

## Build it yourself

Requirements: Node 22, Rust stable, and on Windows nothing else.

```bash
# engine (Rust)
cd engine
cargo test          # 21 tests: container, geometry, pixels, glTF, map types, protocol
cargo build --release

# app
cd ../app
npm ci
npm test            # 53 tests: workspace, audit, decoding, textures, photos, engine contract
npm run build
npm run dist:win    # installer + portable, in app/release/
```

For development, `npm run dev` serves the page and `npm start` opens it in Electron
with `VITE_DEV_SERVER_URL` set. `MIST_ENGINE_PATH` points the app at an engine binary
that is not in the default location.

## Repository layout

```
engine/crates/mist-asset-core   RSC7, drawables, textures, clips, pixels, glTF
engine/crates/mist-asset-cli    the JSON front end (mist-asset-engine)
app/electron                    main process, preload bridge, engine client, scanner, audit
app/src                         React interface and the three.js view
app/tests                       Vitest suites, including the real engine contract
fixtures/                       stream files built by this project, for the tests
```

## Tests

| suite | count | covers |
|---|---|---|
| `cargo test` (core) | 20 | page flags, classification, every skip reason, bounds-checked pointers, full and unconfirmed vertex layouts, skipped geometries, texture dictionaries, BC decoders, PNG chunk CRCs, glTF structure and Y-up conversion, XML and binary map types, damaged copies of a whole file |
| `cargo test` (CLI) | 1 | the real binary answering `ping`, `info`, `mesh`, `texture`, `glb` and errors over the line protocol |
| `npm test` | 53 | manifest dialects, workspace scanning, audit rules, base64 decoding, the texture resolution chain, texture choice inside a dictionary, the photo plan and its file names, and the engine contract against the real binary |

## Known limits

- **No retail GTA V files are in this repository or in CI.** The readers' record
  offsets come from the upstream project, which proves them against 56,630 retail
  files; this project's tests prove its own additions (normals, UVs, submeshes,
  pixels, glTF) against files it builds itself. A file whose vertex declaration does
  not confirm against its stride is shown untextured and says so.
- Shader parameter names are not read, so a dictionary is chosen by archetype and
  name and the texture inside it by name, not by what the shader asks for. The
  picker covers the difference.
- BC7 and the float texture formats have no decoder yet; the dictionary lists them
  with their format and the preview says it cannot show them.
- Enhanced / Gen9 resource versions are not read (the readers target GTA V Legacy
  versions: 165, 162, 13 and 46).
- A clip whose bones are not a ped's is listed with its length but has no stick
  figure.
- The Windows builds are unsigned.

## Licence

MIT (see `LICENSE`). The asset readers are derived from
[cfx-lua-ls](https://github.com/TGIANN/cfx-lua-ls) by TGIANN, also MIT; the exact
files and changes are listed in `THIRD_PARTY_NOTICES.md`. No game content is
included or redistributed. Not affiliated with Rockstar Games or Cfx.re.
