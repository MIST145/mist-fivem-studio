# MIST FiveM Studio — project status

Last updated: 2026-12-16 (v1.2.2).

This file records what is built, what is verified, and what is not. A feature is
listed as done only when a test, a build or a run in this repository proves it.

## Scope note

The development specification was attached to the request, but the attachment did
not arrive: the only file name this session received was the platform's
secret-detection notice. The acceptance criteria used here are therefore the twelve
mandatory objectives in the request itself, plus the feature set the audited
upstream project already implements. When the document is available, the list below
should be re-checked against it.

## Where it stands

| item | state |
|---|---|
| Repository | https://github.com/MIST145/mist-fivem-studio (MIT; public at first, set private by the owner on 2026-12-14) |
| Upstream audited | https://github.com/TGIANN/cfx-lua-ls at `main`, MIT, 5 crates, 77k lines of Rust; its `cfx-lua-assets` crate already reads `RSC7`, drawables, textures and clips |
| Upstream modified? | No. A fork was not created and nothing was pushed to it. |
| Engine | `engine/` — Rust workspace, 2 crates, builds `mist-asset-engine` |
| App | `app/` — Electron 45 + React 19 + TypeScript 5.9 + three.js 0.187 |
| CI | `.github/workflows/ci.yml` — green on `main` (Rust tests, release build, typecheck, app tests against the real engine, renderer build, Linux packaging check) |
| Release | `.github/workflows/release.yml` — Windows x64 NSIS installer + portable, packaged-app smoke test, GitHub Release on `v*` |
| Version | v1.2.2 |

## What was reused, and under what licence

`cfx-lua-ls` is MIT. Five files were copied into `engine/crates/mist-asset-core/src/`
with their licence intact: `lib.rs` (RSC7 container), `drawable.rs` (drawable and
geometry counts), `ytd.rs` (texture dictionaries), `ycd.rs` (clip dictionaries),
`anim.rs` (animation channels, plus `data/skeletons.txt`). Their record offsets are
proven upstream against 56,630 retail GTA V files, which is why they were reused
rather than re-derived here.

Not copied: the Lua language server, the formatter, the native definitions, the game
name lists and the `.deflate` data blobs. None of that is in this repository.
`THIRD_PARTY_NOTICES.md` lists the files and the exact changes.

## Features, with the evidence for each

### Asset engine (Rust)

| feature | evidence |
|---|---|
| `RSC7` classification, page flags, raw-deflate inflation of both page blocks, every skip reason (escrow, empty, XML, unknown, wrong version, too large, truncated, damaged) | `open_skips_with_reason`, `page_size_fields`, `classify_kinds`, `open_reads_both_blocks` |
| Bounds-checked pointer reads: a pointer outside its page block or past the end returns `None`, never a panic | `pointers_are_bounds_checked` |
| Drawable, LOD, geometry, shader and texture counts, stored bounds | `drawable_info_matches_the_fixture` |
| Real geometry: vertex and index buffers decoded, positions, triangle lists, submeshes per geometry, material (shader) index, skipped geometries counted | `mesh_full_layout`, `non_triangle_geometries_are_skipped` |
| Normals and UV0 read from the vertex declaration, accepted only when the element sizes it describes add up exactly to the stride; otherwise the mesh is returned as positions only and says so | `mesh_full_layout` (full layout), `mesh_unconfirmed_declaration_keeps_positions`, `mesh_positions_only_stride` |
| Texture decoding to RGBA8: BC1/DXT1, BC2/DXT3, BC3/DXT5, BC4/ATI1, BC5/ATI2, A8R8G8B8, X8R8G8B8, A8B8G8R8, X8B8G8R8, R8G8B8, A8, L8, A8L8, R5G6B5, X1R5G5B5, A1R5G5B5, A4R4G4B4 | `bc_decoders_known_blocks`, `texture_dictionary_and_pixels` |
| PNG encoder (own CRC32, zlib via miniz_oxide) | `png_is_a_png` (recomputes every chunk CRC bitwise) |
| glTF 2.0 `.glb` export: POSITION/NORMAL/TEXCOORD_0, per-material primitives, textures embedded as PNG, Z-up turned into Y-up | `glb_has_geometry_and_textures` |
| Clip dictionaries: names, hashes, lengths, parts; ped clips posed on the freemode skeleton | `engine_answers_every_op` (clip listing); pose path exercised by `readers` in `damaged_copies_never_panic` |
| Damaged input never panics: every truncation and every single-byte corruption of a whole file is fed through the readers | `damaged_copies_never_panic` |
| Line-delimited JSON protocol: `ping`, `info`, `mesh`, `texture`, `glb`, `pose`; errors answered, process stays alive | `engine_answers_every_op` |

Engine tests: **18** (17 core + 1 protocol), all passing on Linux and Windows.

### Desktop app

| feature | evidence |
|---|---|
| Workspace scan: resources found by `fxmanifest.lua` / `__resource.lua`, stream assets with size and streamed flag, script count | `scanning a server` (Vitest, real temp folder) |
| Manifest parsing in both dialects (`files { ... }`, `files(...)`), comments ignored, `@resource/...` and globs not treated as missing files | `manifests` suite |
| Stream audit: over-budget files, duplicate stream names across resources, duplicates inside one resource, manifest entries missing on disk, empty files, upper-case stream names, clips in `stream/`, assets with no viewer, severity ordering | `stream audit` suite, 8 tests |
| Model view: three.js stage, orbit controls, LOD switch, drawable switch, texture switch, wireframe, grid, real bounds framing, triangle and vertex counts, "no triangles at this LOD" state | run in a real Electron window (screenshots in `docs/`) |
| Texture view: decoded pixels on a canvas, texture strip, format and mip size | same run |
| Clip view: play/pause, frame counter, bones matched, stick figure | same run (clip fixture has no animation channels, so the view reports that honestly) |
| glTF export from the app through a save dialog | engine `glb` op tested; the dialog path is thin IPC over it |
| Engine lifecycle: spawned on demand, request queue with a 120 s timeout, restart after a crash, status in the status bar | `engine` suite drives the binary; status is shown in the UI |
| Path guard: every file request must be inside the opened folder and be a readable asset extension | `isInside` tests plus the guard in `main.ts` |
| Window security: context isolation, sandbox, no node integration, no window.open, navigation blocked, https-only external links, CSP in `index.html` | `app/electron/main.ts`, `app/index.html` |

App tests: **27** (20 unit + 7 against the real engine binary), all passing.

## v1.1.0: props, and the textures they actually use

Until v1.0.1 a model was drawn with whatever dictionary happened to share its index.
For a prop streamed as `v_ret_fh_bench.ydr` reading `v_ret_furniture.ytd`, that is
simply the wrong texture. v1.1.0 asks the file that knows.

**What was added**

- `engine/crates/mist-asset-core/src/ytyp.rs`: map types in both forms in the wild,
  the XML meta FiveM loads and the binary `RSC7` resource. Each archetype carries its
  name, asset type, asset name, texture / clip / drawable / physics dictionaries,
  flags, LOD distance and bounds.
- `app/electron/textures.ts`: the resolution chain, as pure functions.
  1. the drawable's own embedded dictionary;
  2. the dictionary the workspace archetype names, preferring the archetype's own
     resource;
  3. a `.ytd` beside the model under its name;
  4. a `.ytd` elsewhere in the workspace;
  5. otherwise a sentence saying what is missing, and a picker of every candidate.
- The viewer shows which of those it used under the viewport, and offers every
  dictionary and every texture in it.
- A **Props** list in the sidebar, built from the workspace's archetypes: a server
  spawns `prop_bench`, not `prop_bench.ydr`, so that is how they are listed.

**Evidence**

| claim | evidence |
|---|---|
| XML map types are read | Two real `.ytyp` files from public MIT-licensed resources (npwd_props, don-emsprops) parsed with the expected archetype name, texture dictionary, asset type, bounds and LOD distance |
| Binary map types are read | `ytyp_binary_layout_is_read`, on a resource built byte by byte; a file cut in half is refused rather than guessed (`ytyp_rejects_what_it_cannot_read`) |
| Nested extension items are not mistaken for archetypes | `ytyp_xml_reads_archetypes` |
| The chain prefers the archetype over the file name | `textures.test.ts`, 11 tests |
| The chain is wired to the window, not only to the library | A sandbox run with a prop whose dictionary is named differently: the viewport reads `props_shared.ytd, named by archetype prop_bench.`, the picker offers `props_shared.ytd · 1 · archetype`, and 14,785 red pixels of the dictionary's DXT1 texel land on the model |

## Branch `android/apk` (unreleased)

The Android port, branched from `fix/texture-dictionary-resolution` so the APK never
ships an engine older than the texture work. `main` untouched.

**Step 1, done: the operations no longer belong to the Windows binary.** The op
layer moved out of `mist-asset-cli/src/main.rs` into `mist-asset-core/src/ops.rs`,
behind a `Source` trait that answers one question: given a path, give me the bytes.
The desktop binary implements it with `std::fs`; an Android build will implement it
with the storage picker; a WebAssembly build with memory. The protocol, the JSON and
the errors are now one implementation, so they cannot drift between platforms.

| check | result |
|---|---|
| `cargo build` | clean |
| `cargo test` | 20 core + 1 protocol, all pass |
| `info`, `mesh`, unknown op over stdin | answered exactly as before the move |

**Step 2, done: the same operations run in WebAssembly.** `mist-asset-wasm` compiles
the shared ops for `wasm32-unknown-unknown` and exposes a small C ABI: allocate,
load the bytes of the file under inspection, run one request, read a length-prefixed
JSON answer. No binding tooling, no JavaScript glue crate, and the answers are the
same strings the Windows binary writes.

| check | result |
|---|---|
| `cargo build -p mist-asset-wasm --target wasm32-unknown-unknown --release` | 390 KB module |
| `node engine/wasm/smoke.mjs` on `model.ydr` | model, 1 drawable, embedded texture `fixture_texture`, 1 tri, 1 submesh |
| on `multi.ydr` | model, 3 textures `[box_multi, box_side, box_multi_n]`, 2 tris, 2 submeshes |
| on `textures.ytd`, `shared_tex.ytd` | dictionary read and pixels decoded to RGBA |
| on `types.ytyp` | archetypes |

**Step 3, done: the viewer runs in the page.** `src/web/api.ts` implements the same
`MistApi` the Electron build exposes, over the WebAssembly engine and the browser's
folder picker: `src/web/wasm.ts` loads the module and answers `info`, `mesh` and
`texture` from the bytes of whichever file is being looked at. `src/api.ts` uses the
Electron bridge when it exists and this adapter when it does not, so there is one UI
and one texture resolver for both platforms. The resolver, the pool and the
per-material bindings are imported from `electron/textures.ts`, not reimplemented.
Desktop-only extras (glTF export, stream audit, clip playback, prop photography) say
they are unavailable on this platform instead of pretending.

| check | result |
|---|---|
| `tsc --noEmit` | clean |
| `npm run build` | succeeds, module copied to `dist/mist-asset-engine.wasm` (390 KB) |

**Still to do for the APK:** the Android shell (a WebView activity or a Capacitor
project), the Gradle files, and the CI job that builds the APK on a runner that has
the Android SDK. None of that can run here: this machine has no Java and no Android
SDK, so the first APK has to come out of GitHub Actions.

## Branch `fix/texture-dictionary-resolution` (unreleased)

Work in progress on texture dependencies and per-material assignment. Not merged,
not released.

| what | state | evidence |
|---|---|---|
| Every dictionary a model can read is gathered, not just the first | done | `buildSet` collects the drawable's own dictionary, the archetype's, a sibling `.ytd`, a workspace `.ytd`, dictionaries a shader names (only when a `.ytd` of that name exists) and the content match, then loads up to 8 |
| Textures from all of them form one pool | done | `buildPool`, 2 tests: order, first-wins collision with the loser reported |
| Each material is bound separately | done | `assignMaterials`, 4 tests: shader-pointed texture, shader-named texture across dictionaries, no borrowing another material's texture, normal map pairing |
| The viewer draws one material per texture | done | `SceneView.setModel` takes one texture per material and builds a material array |
| Shader → texture association read from the file | **partial** | the engine reports per-shader `textures` and `names`; in the two-material fixture the second shader's reference is not read correctly, so material 1 falls back to material 0's texture (render check: red 26,914 px, blue 0 px where blue was expected) |
| Texture size cap | done | `MAX_SIDE` 1024 → 4096, so a 2K map is no longer halved |
| Shader names in the inspector | done | `DrawableInfo.shaderInfo` |

**Next step for the partial item:** the parameter array of a real shader record is
not at the offset this reader assumes. It needs one dump from a real file (a shader
record's pointers and the strings they reach) to pin the layout, then the binding
becomes exact for embedded and external dictionaries alike.

## v1.2.2: a dictionary whose name is not the model's

Reported: "some files have ytd, others also have ytyp or both". The chain stopped at
the first layout it knew: an embedded dictionary, an archetype-named one, a `.ytd`
beside the model, or one anywhere with the model's name. A prop whose texture sits in
`props_shared.ytd`, in a resource with no `.ytyp`, resolved to nothing and drew grey.

**What changed.** When none of those match, the studio opens the dictionaries it can
reach, resource first, and takes the one that actually contains a texture named after
the model (`pickDictionaryByContent`). Each dictionary is read once and cached, so a
folder of props shares the reads. A resource that ships exactly one dictionary uses
it even when no texture carries the model's name, and the toolbar says which rule
fired.

**Evidence.** `fixtures/plain.ydr` (no embedded textures) was placed as
`prop_lamp.ydr` in a resource holding only `shared_tex.ytd`, with no `.ytyp`. Run in
the real window, the viewport reads `shared_tex.ytd holds a texture called prop_lamp`
and draws **14,785 red pixels**; before this change the same layout resolved to
nothing. Three tests cover the lookup, including the case where no dictionary holds
the name, which must answer nothing rather than guess.

## v1.2.1: the wrong texture was being chosen

Reported from real use: `pg_fw_celebration_used.ydr` (three embedded textures)
drew dark and `bc_selva.yft` drew flat grey, while OpenIV showed both textured.

| cause | evidence | fix |
|---|---|---|
| A drawable's own dictionary always used texture 0 | `asset:textures` returned `textureIndex: 0` for `source === "embedded"`, so a model whose first texture is a flat colour map was painted with it | the embedded dictionary now goes through `pickTextureIndex`, per drawable, with the drawable index passed from the view |
| Nothing avoided normal and specular maps | `pickTextureIndex` returned the first name that contained the model name, or index 0, with no notion of `_n`, `_s`, `_h`, `_msk` maps | the picker takes the name that equals the model, then one that contains it, then the first name that is not a map; `looksLikeColourMap` holds the rule (3 tests) |

Verified end to end in this session: `fixtures/multi.ydr` carries three textures in
the order flat colour, normal, real. With v1.2.0's rule the model drew with the flat
map; with v1.2.1 the selected texture is `box_multi` and the rendered frame holds
35,424 red pixels of that texture against 136 blue.

Still true, and now visible in the inspector: a model with several shaders gets one
texture on all of them, so a vehicle shows its base colour but not its livery. The
engine now reports the shader names it can read with certainty (`default.sps`,
`vehicle_paint1.sps`, ...), which is the data needed to bind one texture per
material next.

## v1.2.0: photographs of every prop, and the branding

| what | how it is proved |
|---|---|
| A shoot renders each prop to PNG through the real viewer, in a window of its own | `MIST_SMOKE_SHOOT` run in this session wrote `prop_bench.png` (512×512, 19,306 lit pixels, 7,858 of them the dictionary's red texel) plus `index.json` and `index.csv` |
| The photo is the viewer's pixels, not a screen grab | The page reads its own canvas back (`toDataURL` on a `preserveDrawingBuffer` renderer) and sends the PNG to the main process; a hidden window's composited layers are not what `capturePage` returns, which is why this route was chosen |
| Framing is the model's own | `SceneView.frameModel` fits the camera to the world bounding box of the stage at a fixed three-quarter angle, so every prop fills the frame the same way |
| What gets photographed | `planPhotos` (7 tests): archetypes are the unit in `props` mode, a missing drawable is reported by name instead of skipped, non-drawable archetypes are ignored, a model shared by two archetypes is shot once, `models` mode takes every `.ydr/.yft/.ydd` |
| File names and the index | `photoFileName` and `indexCsv` (3 tests): path characters become `_`, an empty name becomes `prop`, a repeated name gets `_2`, CSV quotes commas |
| Progress, cancel and failures | The panel shows `done of total · name` from the shoot's own events; a prop whose file holds no drawable is skipped with the reason, a frame that never arrives is reported as failed rather than written blank |
| App icon and page banner | `app/build/icon.ico` is the supplied M mark at seven sizes (16 to 256), `app/src/assets/banner.png` is the supplied MIST banner on the start page |

## Branch `android/apk` (unreleased)

The Android port, branched from `fix/texture-dictionary-resolution` so the APK never
ships an engine older than the texture work. `main` untouched.

**Step 1, done: the operations no longer belong to the Windows binary.** The op
layer moved out of `mist-asset-cli/src/main.rs` into `mist-asset-core/src/ops.rs`,
behind a `Source` trait that answers one question: given a path, give me the bytes.
The desktop binary implements it with `std::fs`; an Android build will implement it
with the storage picker; a WebAssembly build with memory. The protocol, the JSON and
the errors are now one implementation, so they cannot drift between platforms.

| check | result |
|---|---|
| `cargo build` | clean |
| `cargo test` | 20 core + 1 protocol, all pass |
| `info`, `mesh`, unknown op over stdin | answered exactly as before the move |

**Step 2, done: the same operations run in WebAssembly.** `mist-asset-wasm` compiles
the shared ops for `wasm32-unknown-unknown` and exposes a small C ABI: allocate,
load the bytes of the file under inspection, run one request, read a length-prefixed
JSON answer. No binding tooling, no JavaScript glue crate, and the answers are the
same strings the Windows binary writes.

| check | result |
|---|---|
| `cargo build -p mist-asset-wasm --target wasm32-unknown-unknown --release` | 390 KB module |
| `node engine/wasm/smoke.mjs` on `model.ydr` | model, 1 drawable, embedded texture `fixture_texture`, 1 tri, 1 submesh |
| on `multi.ydr` | model, 3 textures `[box_multi, box_side, box_multi_n]`, 2 tris, 2 submeshes |
| on `textures.ytd`, `shared_tex.ytd` | dictionary read and pixels decoded to RGBA |
| on `types.ytyp` | archetypes |

**Step 3, done: the viewer runs in the page.** `src/web/api.ts` implements the same
`MistApi` the Electron build exposes, over the WebAssembly engine and the browser's
folder picker: `src/web/wasm.ts` loads the module and answers `info`, `mesh` and
`texture` from the bytes of whichever file is being looked at. `src/api.ts` uses the
Electron bridge when it exists and this adapter when it does not, so there is one UI
and one texture resolver for both platforms. The resolver, the pool and the
per-material bindings are imported from `electron/textures.ts`, not reimplemented.
Desktop-only extras (glTF export, stream audit, clip playback, prop photography) say
they are unavailable on this platform instead of pretending.

| check | result |
|---|---|
| `tsc --noEmit` | clean |
| `npm run build` | succeeds, module copied to `dist/mist-asset-engine.wasm` (390 KB) |

**Still to do for the APK:** the Android shell (a WebView activity or a Capacitor
project), the Gradle files, and the CI job that builds the APK on a runner that has
the Android SDK. None of that can run here: this machine has no Java and no Android
SDK, so the first APK has to come out of GitHub Actions.

## Branch `fix/texture-dictionary-resolution` (unreleased)

Work in progress on texture dependencies and per-material assignment. Not merged,
not released.

| what | state | evidence |
|---|---|---|
| Every dictionary a model can read is gathered, not just the first | done | `buildSet` collects the drawable's own dictionary, the archetype's, a sibling `.ytd`, a workspace `.ytd`, dictionaries a shader names (only when a `.ytd` of that name exists) and the content match, then loads up to 8 |
| Textures from all of them form one pool | done | `buildPool`, 2 tests: order, first-wins collision with the loser reported |
| Each material is bound separately | done | `assignMaterials`, 4 tests: shader-pointed texture, shader-named texture across dictionaries, no borrowing another material's texture, normal map pairing |
| The viewer draws one material per texture | done | `SceneView.setModel` takes one texture per material and builds a material array |
| Shader → texture association read from the file | **partial** | the engine reports per-shader `textures` and `names`; in the two-material fixture the second shader's reference is not read correctly, so material 1 falls back to material 0's texture (render check: red 26,914 px, blue 0 px where blue was expected) |
| Texture size cap | done | `MAX_SIDE` 1024 → 4096, so a 2K map is no longer halved |
| Shader names in the inspector | done | `DrawableInfo.shaderInfo` |

**Next step for the partial item:** the parameter array of a real shader record is
not at the offset this reader assumes. It needs one dump from a real file (a shader
record's pointers and the strings they reach) to pin the layout, then the binding
becomes exact for embedded and external dictionaries alike.

## v1.2.2: a dictionary whose name is not the model's

Reported: "some files have ytd, others also have ytyp or both". The chain stopped at
the first layout it knew: an embedded dictionary, an archetype-named one, a `.ytd`
beside the model, or one anywhere with the model's name. A prop whose texture sits in
`props_shared.ytd`, in a resource with no `.ytyp`, resolved to nothing and drew grey.

**What changed.** When none of those match, the studio opens the dictionaries it can
reach, resource first, and takes the one that actually contains a texture named after
the model (`pickDictionaryByContent`). Each dictionary is read once and cached, so a
folder of props shares the reads. A resource that ships exactly one dictionary uses
it even when no texture carries the model's name, and the toolbar says which rule
fired.

**Evidence.** `fixtures/plain.ydr` (no embedded textures) was placed as
`prop_lamp.ydr` in a resource holding only `shared_tex.ytd`, with no `.ytyp`. Run in
the real window, the viewport reads `shared_tex.ytd holds a texture called prop_lamp`
and draws **14,785 red pixels**; before this change the same layout resolved to
nothing. Three tests cover the lookup, including the case where no dictionary holds
the name, which must answer nothing rather than guess.

## v1.2.1: the wrong texture was being chosen

Reported from real use: a prop (`pg_fw_celebration_used.ydr`, three embedded
textures) drew dark, and a vehicle (`bc_selva.yft`) drew flat grey, while OpenIV
showed both textured. Two separate causes, both in the choice of texture rather
than in decoding.

1. **Embedded dictionaries always used texture 0.** The main process returned
   `textureIndex: 0` for a drawable's own dictionary. For the firework box the
   first texture is `pg_fw_flat_c`, a flat colour map, so the model was painted
   with that instead of `pg_fw_celebration_used`. Fixed: the same name-based
   choice that external dictionaries already had now runs on the drawable's own
   list, per drawable.
2. **Nothing avoided normal and specular maps.** The choice fell back to the first
   texture in the dictionary even when that texture was `_n`, `_nh`, `_s` or a
   mask. Fixed: `looksLikeColourMap` skips those unless the dictionary holds
   nothing else, and a texture named after the model always wins.

**Evidence.** A fixture was built with the reported shape: three embedded textures
named `box_flat_c` (dark), `box_card_n` (blue) and `box_multi` (red), with the model
called `box_multi`. Run through the real window, the viewport reports
`box_multi · DXT1` as the chosen texture and draws **35,424 red pixels** on the
model, where choosing by index drew the dark one. `pickTextureIndex` has three new
tests for exactly this case.

**Still not right for vehicles.** A `.yft` with several shaders reads several
dictionaries: OpenIV lists `livery_selva`, `vehshare_worn`, `vehshare_army`,
`ehshare_truck`, `vehshare` and `bc_selva` for one boat. The studio binds one
texture to every shader, so a vehicle shows its base colour but not its livery,
dirt or glass. Fixing that needs the shader parameter list, which is not read yet.
To make that tractable, the engine now reports **shader names** when they can be
read with certainty (a string pointer whose value ends in `.sps`; no other field in
these files produces that, so a wrong offset yields nothing rather than a guess).
They are shown in the inspector, so the next step can be driven by real data.

## Verification runs

| what | where | result |
|---|---|---|
| `cargo test --all-targets --locked` | Linux sandbox, Rust 1.100 | 21 passed |
| `npm run typecheck` | Linux sandbox, TypeScript 5.9 | clean |
| `npm test` (Vitest, with `MIST_ENGINE_PATH`) | Linux sandbox | 38 passed |
| `npm run build` | Linux sandbox | renderer and main process bundled |
| Electron window, workspace open, model selected | Linux sandbox under Xvfb with SwiftShader | window drew, engine connected, the `.ydr` fixture rendered textured (13,509 distinct colours in the stage; the fixture's red and green DXT1 texels found at the triangle's pixels) |
| Model view's own text (`MIST_SMOKE_TEXT`) | same run | `1 triangles · 3 vertices · position + normal + uv`, LOD table `high 1 1`, bounds `-1.0, -1.0, 0.0 → 1.0, 1.0, 0.0`, `fixture_texture · DXT1` |
| Texture view | same run, `textures.ytd` selected | `checker · DXT1`, `4 × 4 · mip 0 · DXT1`, inspector `TEXTURES (1) · checker · 4×4 · DXT1 · 8 B` |
| Clip view | same run, `clips.ycd` selected | `Clip fixture · 2.00 s`, `Pause`, and the honest state `the animation is not readable` (the fixture declares no channels) |
| Packaged Windows app (portable) | GitHub Actions, `windows-latest`, `v1.0.0` | the portable executable started, drew its window and captured a 72,302-byte screenshot |
| CI | GitHub Actions, `main` | green |
| Windows installer and portable | GitHub Actions, `v1.0.0` and `v1.0.1` | built, smoke tested, published (see below) |

## Known limitations

1. **No retail GTA V files are available in this environment or in CI.** The record
   offsets of the reused readers are proven upstream against retail files; this
   project's own additions (normals, UVs, submeshes, materials, pixels, glTF) are
   proven against fixtures built byte by byte in `fixtures.rs`. The UV and normal
   offsets are only used when the vertex declaration's element sizes add up to the
   stride, so an unrecognised layout degrades to untextured geometry instead of
   wrong texture coordinates.
2. **BC7 and float texture formats** have no decoder. They are listed with their
   format name and the preview says it cannot show them.
3. **Enhanced / Gen9 resource versions are not read.** The readers target GTA V
   Legacy: 165 (`ydr`, `ydd`), 162 (`yft`), 13 (`ytd`), 46 (`ycd`).
4. **Clip playback needs a ped skeleton.** A clip whose bones are not a ped's is
   listed with its length and reports that it has no stick figure.
5. **Shader parameter names are not read.** Which dictionary a model uses is now
   settled by its archetype and name, and which texture inside that dictionary by
   name, but the file's own shader parameters are still not parsed, so a model whose
   dictionary cannot be found by either route is drawn untextured until the user
   picks one.
6. **The builds are unsigned**, so Windows SmartScreen may ask once.
7. **No auto-update.** Releases are manual downloads.

## Outstanding work

- Read shader parameter names, the last step of texture binding.
- Batch photography: render every prop in the workspace to a folder of PNGs.
- BC7 and BC6H decoders, and the float formats.
- Enhanced (Gen9) resource versions.
- Skinned model playback (a ped model posed by a clip, instead of a stick figure).
- Code signing for the Windows builds.

## Release

| version | published | assets |
|---|---|---|
| v1.0.0 | 2026-12-13 | `MIST-FiveM-Studio-Setup-1.0.0.exe` (117.8 MiB), `MIST-FiveM-Studio-1.0.0-portable.exe` (106.4 MiB) |
| v1.0.1 | 2026-12-13 | the same two artefacts, rebuilt from the tree that carries this file, with the status bar's counts reading `1 model · 1 texture dictionary · 1 clip dictionary` |
| v1.2.2 | 2026-12-16 | `MIST-FiveM-Studio-Setup-1.2.2.exe` and `MIST-FiveM-Studio-1.2.2-portable.exe`, with the dictionary found by its contents |
| v1.2.1 | 2026-12-16 | `MIST-FiveM-Studio-Setup-1.2.1.exe` and `MIST-FiveM-Studio-1.2.1-portable.exe`, with the texture choice fixed |
| v1.2.0 | 2026-12-14 | `MIST-FiveM-Studio-Setup-1.2.0.exe` and `MIST-FiveM-Studio-1.2.0-portable.exe`, with the prop photographer, the new icon and the banner |
| v1.1.0 | 2026-12-14 | `MIST-FiveM-Studio-Setup-1.1.0.exe` (117.0 MiB), `MIST-FiveM-Studio-1.1.0-portable.exe` (106.4 MiB); 21 engine and 38 app tests green on `windows-latest`, the portable build started and captured a 78,968-byte screenshot before publishing |

Downloads: https://github.com/MIST145/mist-fivem-studio/releases

Both builds are produced only by `.github/workflows/release.yml`, which runs the
Rust tests, the release build, the app's typecheck and tests against the real engine,
packages the installer and the portable executable, starts the portable build to
prove it draws a window, and only then publishes.

## Changes in v1.1.0

- Map types (`.ytyp`) in XML and binary form, with archetypes, and a Props list.
- Texture dictionaries are resolved by archetype, then name, then workspace, with
  the source shown in the viewer and every candidate offered.
- 11 new app tests and 3 new engine tests; the engine reports version 1.1.0.

## Changes in v1.0.1

- The status bar now says `1 model` / `1 texture dictionary` instead of
  `1 models` / `1 texture dictionaries` (`plural` in `app/src/decode.ts`).
- `MIST_SMOKE_TEXT` writes the page's own text next to the smoke screenshot, so a
  run records what the window showed.
- This file is part of the tagged tree.

## How to verify any claim above

```bash
cd engine && cargo test --all-targets --locked     # 21 engine tests
cd app && npm ci && npm run typecheck && npm test  # 38 app tests (7 drive the engine)
cd app && npm run build && npx electron .          # the app
```
