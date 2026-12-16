## MIST FiveM Studio v1.3.0-rc.1 (pre-release)

A test build of the texture rework, from the branch `fix/texture-dictionary-resolution`.
Not a stable release, and not merged into `main`.

**What it changes**

- Every texture dictionary a model can read is gathered and loaded, not just the
  first: the drawable's own, the archetype's `textureDictionary`, a `.ytd` beside
  the model, a `.ytd` anywhere carrying its name, dictionaries a shader names (only
  when a `.ytd` of that name exists) and a dictionary found by holding a texture
  named after the model.
- All of those are merged into one texture pool, with the first dictionary winning a
  duplicate name and the loser reported.
- Each material is bound separately: its shader's texture pointer first, then a
  texture name the shader asks for, then the model's name for material 0 only. A
  material with nothing to go on stays untextured and says why, instead of borrowing
  another material's texture.
- Normal maps are paired with the texture they belong to.
- The texture size cap rose from 1024 to 4096, so 2K maps are no longer halved.

**Known to be incomplete**

- The per-shader texture pointer is not read correctly for every shader: in the
  two-material fixture the second material still draws with the first material's
  texture. Materials fall back rather than break, but a vehicle's livery is not
  resolved yet.
- BC7 and BC6H are not decoded.
- No per-material picker in the interface yet.

Expect props with embedded textures and props with external dictionaries to look
right. Expect vehicles with several materials to still look wrong.
