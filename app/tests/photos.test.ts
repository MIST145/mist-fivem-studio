import { describe, expect, it } from "vitest";
import { indexCsv, photoFileName, planPhotos, stemOf } from "../electron/photos";
import type { ArchetypeRef, AssetFile } from "../shared/types";

function model(relPath: string, ext = "ydr"): AssetFile {
  return {
    relPath,
    path: `/server/resources/${relPath}`,
    name: relPath.split("/").pop() ?? relPath,
    ext,
    kind: "model",
    bytes: 100,
    streamed: true,
  };
}

function archetype(name: string, assetName: string | null, dictionary: string | null, assetType = "drawable"): ArchetypeRef {
  return {
    name,
    assetName,
    textureDictionary: dictionary,
    clipDictionary: null,
    drawableDictionary: null,
    assetType,
    file: "/server/types.ytyp",
    resource: "props",
  };
}

describe("photo planning", () => {
  it("photographs the props an archetype names, with their dictionary", () => {
    const plan = planPhotos({
      assets: [model("props/stream/prop_bench.ydr"), model("props/stream/prop_lamp.ydr")],
      archetypes: [archetype("prop_bench", "prop_bench", "props_shared"), archetype("prop_lamp", "prop_lamp", null)],
      scope: "props",
    });
    expect(plan.targets.map((target) => target.name)).toEqual(["prop_bench", "prop_lamp"]);
    expect(plan.targets[0].textureDictionary).toBe("props_shared");
    expect(plan.skipped).toEqual([]);
  });

  it("says which archetype has no drawable here instead of skipping it silently", () => {
    const plan = planPhotos({
      assets: [model("props/stream/prop_bench.ydr")],
      archetypes: [archetype("prop_ghost", "prop_ghost", "ghost_tex")],
      scope: "props",
    });
    expect(plan.targets).toEqual([]);
    expect(plan.skipped[0].reason).toContain("prop_ghost is not in this workspace");
  });

  it("ignores archetypes that are not drawables", () => {
    const plan = planPhotos({
      assets: [model("props/stream/prop_bench.ydr")],
      archetypes: [archetype("prop_bench", "prop_bench", null, "clash")],
      scope: "props",
    });
    expect(plan.targets).toEqual([]);
  });

  it("photographs one model once even when two archetypes share it", () => {
    const plan = planPhotos({
      assets: [model("props/stream/prop_bench.ydr")],
      archetypes: [archetype("prop_bench", "prop_bench", null), archetype("prop_bench_b", "prop_bench", null)],
      scope: "props",
    });
    expect(plan.targets).toHaveLength(1);
    expect(plan.targets[0].name).toBe("prop_bench");
  });

  it("takes every model file in models mode, including fragments and dictionaries", () => {
    const plan = planPhotos({
      assets: [model("a/x.ydr"), model("a/y.yft", "yft"), model("a/z.ydd", "ydd"), model("a/t.ytd", "ytd")],
      archetypes: [],
      scope: "models",
    });
    expect(plan.targets.map((target) => target.name)).toEqual(["x", "y", "z"]);
  });

  it("reads the drawable name from the file name", () => {
    expect(stemOf("/server/resources/props/stream/prop_bench.ydr")).toBe("prop_bench");
  });
});

describe("photo file names", () => {
  it("keeps names a shell and a shop script can use", () => {
    const taken = new Set<string>();
    expect(photoFileName("prop_bench", taken)).toBe("prop_bench.png");
    expect(photoFileName("v_ret/fh:table 01", taken)).toBe("v_ret_fh_table_01.png");
    expect(photoFileName("...", taken)).toBe("prop.png");
  });

  it("never writes the same file twice", () => {
    const taken = new Set<string>();
    expect(photoFileName("bench", taken)).toBe("bench.png");
    expect(photoFileName("bench", taken)).toBe("bench_2.png");
    expect(photoFileName("bench", taken)).toBe("bench_3.png");
  });
});

describe("the index", () => {
  it("writes a header and one line per photo, quoting what needs quoting", () => {
    const csv = indexCsv([
      { name: "prop_bench", photo: "prop_bench.png", file: "props/stream/prop_bench.ydr", archetype: "prop_bench", textureDictionary: "props_shared" },
      { name: "sign, big", photo: "sign_big.png", file: "props/stream/sign.ydr", archetype: null, textureDictionary: null },
    ]);
    const lines = csv.trim().split("\n");
    expect(lines[0]).toBe("name,photo,file,archetype,texture_dictionary");
    expect(lines[1]).toBe("prop_bench,prop_bench.png,props/stream/prop_bench.ydr,prop_bench,props_shared");
    expect(lines[2]).toBe('"sign, big",sign_big.png,props/stream/sign.ydr,,');
  });
});
