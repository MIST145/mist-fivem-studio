// The real engine binary against the real fixtures: the contract the app
// depends on, checked without a window. Skipped (with a reason) when the Rust
// binary has not been built, so the JS suite still runs on its own.
import { describe, expect, it } from "vitest";
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const exe = process.platform === "win32" ? "mist-asset-engine.exe" : "mist-asset-engine";
const candidates = [
  process.env.MIST_ENGINE_PATH,
  path.resolve(__dirname, "..", "..", "engine", "target", "release", exe),
  path.resolve(__dirname, "..", "..", "engine", "target", "debug", exe),
].filter((value): value is string => Boolean(value));
const binary = candidates.find((file) => fs.existsSync(file));
const fixtures = path.resolve(__dirname, "..", "..", "fixtures");
const model = path.join(fixtures, "model.ydr");
const dictionary = path.join(fixtures, "textures.ytd");
const clips = path.join(fixtures, "clips.ycd");

function ask(binaryPath: string, request: Record<string, unknown>): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    const child = spawn(binaryPath, [], { stdio: ["pipe", "pipe", "pipe"] });
    let out = "";
    child.stdout.setEncoding("utf8");
    child.stdout.on("data", (chunk: string) => {
      out += chunk;
    });
    child.on("error", reject);
    child.on("close", () => {
      const line = out.trim().split("\n").pop() ?? "";
      try {
        resolve(JSON.parse(line));
      } catch (error) {
        reject(error);
      }
    });
    child.stdin.write(`${JSON.stringify({ id: 1, ...request })}\n`);
    child.stdin.end();
  });
}

const suite = binary ? describe : describe.skip;

suite("asset engine", () => {
  it("reports its version", async () => {
    const answer = await ask(binary!, { op: "ping" });
    expect(answer.ok).toBe(true);
    expect((answer.result as { engine: string }).engine).toBe("mist-asset-engine");
  });

  it("reads a model's drawables, LODs and embedded textures", async () => {
    const answer = await ask(binary!, { op: "info", path: model });
    expect(answer.ok).toBe(true);
    const result = answer.result as {
      kind: string;
      drawables: { name: string; lods: ({ triangles: number } | null)[]; textures: { format: string }[] }[];
    };
    expect(result.kind).toBe("model");
    expect(result.drawables[0].name).toBe("fixture_model");
    expect(result.drawables[0].lods[0]?.triangles).toBe(1);
    expect(result.drawables[0].textures[0].format).toBe("DXT1");
  });

  it("returns real vertex data with normals and UVs", async () => {
    const answer = await ask(binary!, { op: "mesh", path: model });
    const result = answer.result as { layout: string; positions: string; vertices: number; triangles: number };
    expect(result.layout).toBe("position+normal+uv");
    expect(result.vertices).toBe(3);
    expect(result.triangles).toBe(1);
    // 3 vertices x 3 floats x 4 bytes = 36 bytes -> 48 base64 characters.
    expect(result.positions.length).toBe(48);
  });

  it("decodes texture pixels", async () => {
    const answer = await ask(binary!, { op: "texture", path: dictionary });
    const result = answer.result as { width: number; height: number; format: string; rgba: string };
    expect(result.width).toBe(4);
    expect(result.height).toBe(4);
    expect(result.format).toBe("DXT1");
    expect(result.rgba.length).toBeGreaterThan(20);
  });

  it("lists a clip dictionary", async () => {
    const answer = await ask(binary!, { op: "info", path: clips });
    const result = answer.result as { kind: string; clips: { name: string; seconds: number }[] };
    expect(result.kind).toBe("clips");
    expect(result.clips[0].name).toBe("fixture");
    expect(result.clips[0].seconds).toBe(2);
  });

  it("exports a glb that starts with the glTF magic", async () => {
    const out = path.join(fixtures, "engine-test.glb");
    const answer = await ask(binary!, { op: "glb", path: model, out });
    expect(answer.ok).toBe(true);
    const bytes = fs.readFileSync(out);
    expect(bytes.subarray(0, 4).toString("latin1")).toBe("glTF");
    fs.unlinkSync(out);
  });

  it("answers an error instead of crashing", async () => {
    const answer = await ask(binary!, { op: "info", path: path.join(fixtures, "absent.ydr") });
    expect(answer.ok).toBe(false);
    expect(String(answer.error)).toContain("absent.ydr");
  });
});
