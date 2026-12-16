## MIST FiveM Studio v1.2.1

Fixes the texture that was being chosen, reported from real use.

**What was wrong.** A prop with three embedded textures drew dark, and a vehicle
drew flat grey. The textures were decoded correctly; the wrong one was applied.

- A drawable's own dictionary always used texture 0. For a firework box whose
  first texture is a flat colour map, that meant the model was painted with the
  flat map instead of the one named after it.
- Nothing avoided normal and specular maps. A dictionary holding `_n` or `_s` maps
  could hand one of those to the renderer.

**What it does now.** The texture named after the model wins, then a name that
contains it, then the first texture that is not a normal, specular, height or mask
map. The same rule runs on embedded dictionaries, per drawable.

**New.** The engine reports the shader names a model asks for (`default.sps`,
`vehicle_paint1.sps`, ...) when they can be read with certainty, and the inspector
shows them. That is the data needed to bind one texture per material, which is what
a vehicle with a livery needs.

**Known limit, unchanged.** A model with several shaders still gets one texture on
all of them, so a vehicle shows its base colour but not its livery, dirt or glass.
