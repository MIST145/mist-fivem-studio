import { describe, expect, it } from "vitest";
import { assignMaterials, buildPool, pickDictionaryByContent, pickTextureIndex, resolveTexture, textureCandidates, type ResolveInput } from "../electron/textures";
import type { ArchetypeRef } from "../shared/types";

const archetype = (over: Partial<ArchetypeRef> = {}): ArchetypeRef => ({
  name: "prop_bench",
  assetName: "prop_bench",
  textureDictionary: "props_shared",
  clipDictionary: null,
  drawableDictionary: null,
  assetType: "drawable",
  file: "/server/resources/props/props.ytyp",
  resource: "props",
  ...over,
});

const input = (over: Partial<ResolveInput> = {}): ResolveInput => ({
  assetPath: "/server/resources/props/stream/prop_bench.ydr",
  embedded: 0,
  resource: "props",
  textureFiles: [
    { path: "/server/resources/props/stream/props_shared.ytd", stem: "props_shared", resource: "props" },
  ],
  archetypes: [],
  ...over,
});

describe("texture resolution", () => {
  it("prefers the textures the drawable carries", () => {
    const answer = resolveTexture(input({ embedded: 2 }));
    expect(answer.source).toBe("embedded");
    expect(answer.path).toBe("/server/resources/props/stream/prop_bench.ydr");
    expect(answer.detail).toContain("2 textures");
  });

  it("follows the archetype to a dictionary named differently from the model", () => {
    const answer = resolveTexture(input({ archetypes: [archetype()] }));
    expect(answer.source).toBe("archetype");
    expect(answer.path).toBe("/server/resources/props/stream/props_shared.ytd");
    expect(answer.archetype).toBe("prop_bench");
    expect(answer.detail).toContain("named by archetype prop_bench");
  });

  it("prefers the archetype's dictionary inside its own resource", () => {
    const answer = resolveTexture(
      input({
        archetypes: [archetype()],
        textureFiles: [
          { path: "/server/resources/other/props_shared.ytd", stem: "props_shared", resource: "other" },
          { path: "/server/resources/props/stream/props_shared.ytd", stem: "props_shared", resource: "props" },
        ],
      }),
    );
    expect(answer.path).toBe("/server/resources/props/stream/props_shared.ytd");
  });

  it("falls back to a dictionary beside the model", () => {
    const answer = resolveTexture(
      input({
        textureFiles: [{ path: "/server/resources/props/stream/prop_bench.ytd", stem: "prop_bench", resource: "props" }],
      }),
    );
    expect(answer.source).toBe("sibling");
    expect(answer.path).toBe("/server/resources/props/stream/prop_bench.ytd");
  });

  it("finds a dictionary shipped elsewhere in the workspace", () => {
    const answer = resolveTexture(
      input({
        textureFiles: [{ path: "/server/resources/vehicles/prop_bench.ytd", stem: "prop_bench", resource: "vehicles" }],
      }),
    );
    expect(answer.source).toBe("workspace");
  });

  it("says what is missing instead of guessing", () => {
    const answer = resolveTexture(input({ archetypes: [archetype()], textureFiles: [] }));
    expect(answer.source).toBe("none");
    expect(answer.path).toBeNull();
    expect(answer.detail).toContain("props_shared.ytd");
  });

  it("matches names whatever their case", () => {
    const answer = resolveTexture(
      input({
        assetPath: "/server/resources/props/stream/Prop_Bench.YDR",
        archetypes: [archetype({ assetName: "PROP_BENCH" })],
      }),
    );
    expect(answer.source).toBe("archetype");
  });

  it("offers the likely dictionaries first, then the rest of the folder", () => {
    const candidates = textureCandidates(
      input({
        archetypes: [archetype()],
        textureFiles: [
          { path: "/server/resources/props/stream/other.ytd", stem: "other", resource: "props" },
          { path: "/server/resources/props/stream/props_shared.ytd", stem: "props_shared", resource: "props" },
          { path: "/server/resources/vehicles/far.ytd", stem: "far", resource: "vehicles" },
        ],
      }),
    );
    expect(candidates.map((c) => c.name)).toEqual(["props_shared.ytd", "other.ytd"]);
    expect(candidates[0].source).toBe("archetype");
  });
});

describe("choosing the texture inside a dictionary", () => {
  it("takes the one named after the model", () => {
    expect(pickTextureIndex("prop_bench", ["props_shared_diffuse", "prop_bench"])).toBe(1);
  });

  it("accepts a name that contains it", () => {
    expect(pickTextureIndex("prop_bench", ["props_shared", "prop_bench_diffuse"])).toBe(1);
  });

  it("uses the first texture when nothing matches", () => {
    expect(pickTextureIndex("prop_bench", ["a", "b"])).toBe(0);
    expect(pickTextureIndex("prop_bench", [])).toBe(0);
  });

  it("never paints a normal or specular map over the model", () => {
    // The real case: a firework box whose dictionary holds a colour map, a
    // normal map and a mask. Index 0 was the flat colour map, and the box came
    // out dark; the texture named after the model is the right one.
    const names = ["pg_fw_flat_c", "pg_fw_card_n", "pg_fw_celebration_used"];
    expect(pickTextureIndex("pg_fw_celebration_used", names)).toBe(2);
  });

  it("prefers a colour map when the model's name matches nothing", () => {
    expect(pickTextureIndex("prop_bench", ["prop_bench_n", "prop_bench_s", "props_shared"])).toBe(2);
  });

  it("falls back to the first texture when every name looks like a map", () => {
    expect(pickTextureIndex("prop_bench", ["prop_bench_n", "prop_bench_s"])).toBe(0);
  });

  it("finds the dictionary that holds the texture when its name says nothing", () => {
    // The reported layout: a prop with no sibling .ytd and no .ytyp, its texture
    // inside a dictionary called something else.
    const candidates = [
      { path: "/s/stream/other.ytd", names: ["other_thing", "other_trim"] },
      { path: "/s/stream/shared_tex.ytd", names: ["prop_lamp"] },
    ];
    expect(pickDictionaryByContent(candidates, "prop_lamp")).toBe("/s/stream/shared_tex.ytd");
  });

  it("takes a dictionary holding a texture that starts with the model's name", () => {
    const candidates = [{ path: "/s/a.ytd", names: ["prop_bench_01"] }, { path: "/s/b.ytd", names: ["zzz"] }];
    expect(pickDictionaryByContent(candidates, "prop_bench")).toBe("/s/a.ytd");
  });

  it("answers nothing rather than guessing when no dictionary holds the name", () => {
    const candidates = [{ path: "/s/a.ytd", names: ["a"] }, { path: "/s/b.ytd", names: null }];
    expect(pickDictionaryByContent(candidates, "prop_bench")).toBeNull();
  });

  it("combines the model's own textures with every external dictionary", () => {
    const { pool, collisions } = buildPool([
      { dictionary: "/m.ydr", embedded: true, names: ["body"] },
      { dictionary: "/a.ytd", embedded: false, names: ["trim", "vehshare"] },
      { dictionary: "/b.ytd", embedded: false, names: ["livery"] },
    ]);
    expect(pool.map((entry) => entry.name)).toEqual(["body", "trim", "vehshare", "livery"]);
    expect(collisions).toEqual([]);
  });

  it("keeps the first dictionary when two hold the same name, and says so", () => {
    const { pool, collisions } = buildPool([
      { dictionary: "/m.ydr", embedded: true, names: ["body"] },
      { dictionary: "/a.ytd", embedded: false, names: ["body"] },
    ]);
    expect(pool).toHaveLength(1);
    expect(pool[0].dictionary).toBe("/m.ydr");
    expect(collisions).toEqual([{ name: "body", kept: "/m.ydr", dropped: "/a.ytd" }]);
  });

  it("binds each material to the texture its shader points at", () => {
    const { pool } = buildPool([{ dictionary: "/m.ydr", embedded: true, names: ["body", "side"] }]);
    const bindings = assignMaterials({
      materials: 2,
      pool,
      stem: "thing",
      shaderInfo: [
        { name: "default.sps", textures: [0], names: [] },
        { name: "default.sps", textures: [1], names: [] },
      ],
    });
    expect(bindings[0].texture?.name).toBe("body");
    expect(bindings[1].texture?.name).toBe("side");
  });

  it("binds a material by the name its shader asks for, across dictionaries", () => {
    const { pool } = buildPool([
      { dictionary: "/m.ydr", embedded: true, names: ["body"] },
      { dictionary: "/vehshare.ytd", embedded: false, names: ["vehicle_generic"] },
    ]);
    const bindings = assignMaterials({
      materials: 2,
      pool,
      stem: "boat",
      shaderInfo: [
        { name: "default.sps", textures: [], names: ["body"] },
        { name: "vehicle_generic.sps", textures: [], names: ["vehicle_generic"] },
      ],
    });
    expect(bindings[0].texture?.dictionary).toBe("/m.ydr");
    expect(bindings[1].texture?.dictionary).toBe("/vehshare.ytd");
  });

  it("gives a material with nothing to go on no texture, not another one's", () => {
    const { pool } = buildPool([{ dictionary: "/a.ytd", embedded: false, names: ["body"] }]);
    const bindings = assignMaterials({
      materials: 2,
      pool,
      stem: "boat",
      shaderInfo: [
        { name: "default.sps", textures: [], names: ["body"] },
        { name: "glass.sps", textures: [], names: ["glass_scratch"] },
      ],
    });
    expect(bindings[0].texture?.name).toBe("body");
    expect(bindings[1].texture).toBeNull();
    expect(bindings[1].reason).toContain("glass_scratch");
  });

  it("finds the normal map that belongs to a material's texture", () => {
    const { pool } = buildPool([{ dictionary: "/a.ytd", embedded: false, names: ["body", "body_n"] }]);
    const bindings = assignMaterials({ materials: 1, pool, stem: "body" });
    expect(bindings[0].texture?.name).toBe("body");
    expect(bindings[0].normal?.name).toBe("body_n");
  });
});
