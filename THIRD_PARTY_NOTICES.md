# Third-party notices

MIST FiveM Studio is MIT licensed (see `LICENSE`). It builds on the following
work.

## cfx-lua-ls — asset readers

<https://github.com/TGIANN/cfx-lua-ls> — Copyright (c) 2026 TGIANN — MIT.

The files below started as part of that project's `cfx-lua-assets` crate and were
copied into `engine/crates/mist-asset-core/src/`:

| file | what it does | changes here |
|---|---|---|
| `lib.rs` | `RSC7` container: classification, page flags, inflate, bounds-checked pointer reads | the game name/archetype lists were removed (`game.rs` and its `.deflate` data are not shipped), the test module is this project's own |
| `drawable.rs` | drawable, LOD, geometry, shader and texture counts; stored bounds; a positions-and-triangles mesh reader | unchanged in behaviour; the geometry reader in `geometry.rs` supersedes `mesh_at` for the viewer and adds normals, UVs and submeshes |
| `ytd.rs` | texture dictionaries: names, sizes, formats, mip levels and pixel pointers | unchanged |
| `ycd.rs` | clip dictionaries: clip names, hashes, lengths and parts | unchanged |
| `anim.rs` | animation channels decoded to bone transforms, posed on the freemode ped skeletons | unchanged; `data/skeletons.txt` is copied with it |

New in this project: `geometry.rs` (normals, UV0, submeshes and material indices,
with the vertex declaration confirmed against the stride), `pixels.rs` (BC1, BC2,
BC3, BC4, BC5 and uncompressed formats to RGBA8, plus a PNG encoder), `gltf.rs`
(glTF 2.0 `.glb` export with embedded textures), `fixtures.rs` (files built by
this project for its tests) and the whole `mist-asset-cli` front end.

The upstream project's `NOTICE` also covers lua-language-server, EmmyLuaCodeStyle,
fivem-lls-addon and the GTA V / CFX native definitions. **None of that data is
included here**: this repository ships no Lua language data, no native
definitions and no game name lists. Only the asset readers above are reused.

## Runtime libraries

| project | licence | used for |
|---|---|---|
| Electron | MIT | the desktop shell |
| React, React DOM | MIT | the interface |
| three.js | MIT | the 3D view |
| miniz_oxide | MIT / Zlib | inflating `RSC7` pages, deflating PNG data |
| serde_json | MIT / Apache-2.0 | the engine's JSON protocol |
| Vite, esbuild, TypeScript, Vitest | MIT / Apache-2.0 | building and testing |
| electron-builder | MIT | the Windows installer and portable build |

## Game content

No GTA V, FiveM or Rockstar Games content is included or redistributed. The
viewer reads files the user already has. The test fixtures under `fixtures/` are
built byte by byte by `engine/crates/mist-asset-core/src/fixtures.rs`; they
contain no game data.

GTA V, FiveM and Rockstar Games are trademarks of their respective owners. This
project is not affiliated with or endorsed by them.
