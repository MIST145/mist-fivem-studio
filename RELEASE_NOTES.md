## MIST FiveM Studio v1.1.0

Props now arrive with the textures they are meant to wear.

**Texture binding.** A model with its own embedded dictionary still uses it. One
without is matched through the archetype in the workspace's `.ytyp` first, so
`prop_bench` can read `props_shared.ytd`; then a `.ytd` beside the file; then one
elsewhere in the workspace. The viewport says which it used, and the picker offers
every dictionary and every texture in it.

**Props by name.** `.ytyp` map types are read in both forms in the wild, the XML meta
FiveM loads and the binary resource the game archives hold. The new Props list shows
every archetype with its asset type and texture dictionary, and opens the drawable it
names.

**Tests.** 21 engine tests and 38 app tests, including the resolution chain and both
map types formats. The Windows installer and portable are built, started and
screenshotted by the release workflow before publishing.

Still open: shader parameter names, BC7, Gen9 resources, skinned playback, signing.
