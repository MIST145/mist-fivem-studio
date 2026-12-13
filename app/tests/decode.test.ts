import { describe, expect, it } from "vitest";
import { decodeMesh, decodePose, decodeTexture, formatBytes, formatCount } from "../src/decode";

const base64 = (bytes: Uint8Array): string => Buffer.from(bytes).toString("base64");

describe("decoding engine answers", () => {
  it("turns base64 floats and indices back into arrays", () => {
    const positions = new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]);
    const indices = new Uint32Array([0, 1, 2]);
    const mesh = decodeMesh({
      name: "tri",
      layout: "position+normal+uv",
      vertices: 3,
      triangles: 1,
      positions: base64(new Uint8Array(positions.buffer)),
      normals: "",
      uvs: "",
      indices: base64(new Uint8Array(indices.buffer)),
      submeshes: [{ material: 0, indexStart: 0, indexCount: 3, vertices: 3 }],
      skipped: 0,
      bounds: { min: [0, 0, 0], max: [1, 1, 0] },
    });
    expect(Array.from(mesh.positions)).toEqual([0, 0, 0, 1, 0, 0, 0, 1, 0]);
    expect(Array.from(mesh.indices)).toEqual([0, 1, 2]);
    expect(mesh.triangles).toBe(1);
  });

  it("keeps texture pixels as an RGBA buffer", () => {
    const rgba = new Uint8Array([255, 0, 0, 255, 0, 255, 0, 255]);
    const texture = decodeTexture({
      name: "checker",
      width: 2,
      height: 1,
      format: "DXT1",
      level: 0,
      levels: 1,
      rgba: base64(rgba),
    });
    expect(texture.rgba.length).toBe(8);
    expect(texture.rgba[0]).toBe(255);
    expect(texture.rgba[5]).toBe(255);
  });

  it("reads a pose's joints and lines", () => {
    const positions = new Float32Array([0, 0, 0, 1, 0, 0]);
    const pose = decodePose({
      kind: "pose",
      seconds: 1,
      frames: 2,
      joints: 1,
      lines: [[0, 0]],
      positions: base64(new Uint8Array(positions.buffer)),
      matched: 40,
      total: 42,
    });
    expect(pose.frames).toBe(2);
    expect(pose.lines).toEqual([[0, 0]]);
    expect(pose.positions.length).toBe(6);
  });

  it("formats sizes and counts", () => {
    expect(formatBytes(0)).toBe("0 B");
    expect(formatBytes(999)).toBe("999 B");
    expect(formatBytes(1536)).toBe("1.5 KiB");
    expect(formatBytes(20 * 1024 * 1024)).toBe("20 MiB");
    expect(formatCount(12345)).toBe("12,345");
  });
});
