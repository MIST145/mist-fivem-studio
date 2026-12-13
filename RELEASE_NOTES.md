## MIST FiveM Studio 1.0.0

The first release: a Windows workspace and asset viewer for FiveM development.

### What you can do

- Open a server folder and browse every resource and stream file it contains.
- Open `.ydr`, `.yft` and `.ydd` models: every LOD, real decoded geometry with
  normals and UVs, embedded textures applied, shader counts, bounds, wireframe.
- Open `.ytd` texture dictionaries: decode BC1, BC2, BC3, BC4, BC5 and the
  uncompressed formats, browse them as a strip.
- Open `.ycd` clip dictionaries: list the clips and play a ped clip on the
  freemode skeleton.
- Export any LOD as a `.glb` with its textures embedded as PNG.
- Run the stream audit: over-budget files, duplicate stream names, manifest
  entries missing on disk, empty files, upper-case stream names, clips in
  `stream/`.

### Install

- `MIST-FiveM-Studio-Setup-1.0.0.exe` installs per user and can choose its folder.
- `MIST-FiveM-Studio-1.0.0-portable.exe` runs without installing.

Windows 10/11 x64. The builds are unsigned, so SmartScreen may ask once.

### Notes

- Encrypted (Asset Escrow) files are named, never read.
- BC7 and float texture formats are listed but have no preview yet.
- GTA V Legacy resource versions are read (165, 162, 13, 46).
