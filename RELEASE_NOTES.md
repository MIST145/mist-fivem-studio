## MIST FiveM Studio v1.2.0

Photographs of every prop, and the new identity.

**Prop photography.** Pick a folder, a size and what to shoot, and the studio
renders each prop to PNG: framed to the model's own bounds from three-quarters,
textured with the dictionary it resolves to. Each shoot writes `index.json` and
`index.csv` naming every photo, its file, its archetype and its texture
dictionary, so a shop, a garage menu or a server wiki can read the result.
Progress and a stop button are in the panel; props whose file holds no drawable
are listed with the reason instead of leaving a blank image.

The photos are the viewer's own pixels, read back from its canvas. They are not
screen grabs.

**Icon and banner.** The M mark is now the application icon at seven sizes, and
the MIST banner is on the start page.

Everything from v1.1.0 is here: `.ytyp` map types in both XML and binary form,
texture dictionaries resolved by archetype and name, and the Props list.
