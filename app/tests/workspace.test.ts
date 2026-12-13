import { describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { assetKindOf, isInside, isReadableAsset, parseManifest, scanWorkspace } from "../electron/workspace";

function tempServer(): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "mist-ws-"));
  const write = (rel: string, body: string | Buffer = "x") => {
    const full = path.join(root, rel);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, body);
  };
  write(
    "resources/[vehicles]/adder/fxmanifest.lua",
    `fx_version 'cerulean'
game 'gta5'
files {
  'stream/adder.yft',
  'data/vehicles.meta',
  'data/missing.meta',
}
client_scripts { 'client.lua' }
server_scripts { '@oxmysql/lib/MySQL.lua', 'server.lua' }
`,
  );
  write("resources/[vehicles]/adder/stream/adder.yft", Buffer.alloc(64));
  write("resources/[vehicles]/adder/stream/adder.ytd", Buffer.alloc(32));
  write("resources/[vehicles]/adder/client.lua", "-- client");
  write("resources/[vehicles]/adder/server.lua", "-- server");
  write("resources/[vehicles]/adder/data/vehicles.meta", "<meta/>");
  write("resources/map/fxmanifest.lua", "fx_version 'cerulean'\ngame 'gta5'\nfiles { 'stream/x.ydr' }\n");
  write("resources/map/stream/x.ydr", Buffer.alloc(16));
  write("resources/map/stream/X.ydr", Buffer.alloc(16));
  return root;
}

describe("manifests", () => {
  it("reads the blocks both dialects use", () => {
    const info = parseManifest(
      `fx_version 'cerulean'
game 'gta5'
files { 'a.ydr', "b.ytd" }
client_scripts { 'client.lua' }
server_scripts { '@oxmysql/lib/MySQL.lua' }
data_file 'VEHICLE_METADATA_FILE' 'data/vehicles.meta'
`,
      "fxmanifest",
    );
    expect(info.files).toEqual(["a.ydr", "b.ytd"]);
    expect(info.clientScripts).toEqual(["client.lua"]);
    expect(info.serverScripts).toEqual(["@oxmysql/lib/MySQL.lua"]);
    expect(info.dataFiles).toEqual(["data/vehicles.meta"]);
    expect(info.game).toBe("gta5");
    expect(info.fxVersion).toBe("cerulean");
  });

  it("ignores commented-out entries", () => {
    const info = parseManifest("files {\n-- 'gone.ydr',\n'kept.ydr'\n}", "fxmanifest");
    expect(info.files).toEqual(["kept.ydr"]);
  });

  it("accepts the call form", () => {
    expect(parseManifest("files('a.ydr')", "fxmanifest").files).toEqual(["a.ydr"]);
  });
});

describe("asset kinds", () => {
  it("maps extensions", () => {
    expect(assetKindOf("adder.yft")).toBe("model");
    expect(assetKindOf("adder.YDR")).toBe("model");
    expect(assetKindOf("walls.ytd")).toBe("texture");
    expect(assetKindOf("walk.ycd")).toBe("clip");
    expect(assetKindOf("x.ybn")).toBe("collision");
    expect(assetKindOf("readme.txt")).toBe("unknown");
    expect(isReadableAsset("a.ytd")).toBe(true);
    expect(isReadableAsset("a.ymap")).toBe(false);
  });
});

describe("scanning a server", () => {
  const root = tempServer();
  const workspace = scanWorkspace(root);

  it("finds resources by their manifest", () => {
    expect(workspace.resources.map((r) => r.name).sort()).toEqual(["adder", "map"]);
    expect(workspace.resources.every((r) => r.manifest === "fxmanifest")).toBe(true);
  });

  it("collects stream assets with their size and place", () => {
    const adder = workspace.resources.find((r) => r.name === "adder")!;
    expect(adder.assets.map((a) => a.name).sort()).toEqual(["adder.yft", "adder.ytd"]);
    expect(adder.assets.every((a) => a.streamed)).toBe(true);
    expect(adder.assets.find((a) => a.name === "adder.yft")!.bytes).toBe(64);
    expect(adder.assets[0].relPath).toContain("resources/[vehicles]/adder/stream/");
  });

  it("reports manifest entries that are not on disk, and ignores @ and globs", () => {
    const adder = workspace.resources.find((r) => r.name === "adder")!;
    expect(adder.missing).toEqual(["data/missing.meta"]);
    expect(adder.scriptFiles).toBe(2);
  });

  it("keeps the paths inside the workspace", () => {
    const asset = workspace.assets[0];
    expect(isInside(root, asset.path)).toBe(true);
    expect(isInside(root, path.join(root, "..", "outside.ydr"))).toBe(false);
    expect(isInside(root, root)).toBe(false);
  });
});
