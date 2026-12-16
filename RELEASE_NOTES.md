## MIST FiveM Studio v1.2.2

Finds the texture dictionary when its name is not the model's.

**The problem.** Servers lay their files out differently: some ship a `.ytd` beside
the model, some only a `.ytyp` naming the dictionary, some both. The studio only knew
how to follow those shapes, so a prop whose texture lives in `props_shared.ytd`, in a
resource with no `.ytyp`, resolved to nothing and drew grey.

**What it does now.** In order: the dictionary the archetype names, a `.ytd` beside
the model, a `.ytd` anywhere carrying the model's name, then the files themselves:
the studio opens the resource's dictionaries and takes the one that actually holds a
texture named after the model. A resource with a single dictionary uses it even when
no texture carries the model's name. The toolbar says which rule fired, and the
dictionary list still lets you pick another.

**Also in this release.** The dictionary a model reads is chosen per drawable, so a
file with several drawables no longer shares one texture between them.

**Known limit, unchanged.** A model with several shaders still gets one texture on
all of them, so a vehicle shows its base colour but not its livery, dirt or glass.
