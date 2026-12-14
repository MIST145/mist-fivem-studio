import { describe, expect, it } from "vitest";
import type { AssetFile, ResourceInfo, WorkspaceInfo } from "../shared/types";
import { auditWorkspace } from "../electron/audit";

function asset(relPath: string, bytes: number, streamed = true): AssetFile {
  const name = relPath.split("/").pop()!;
  const ext = name.split(".").pop()!.toLowerCase();
  return {
    relPath,
    path: `/server/${relPath}`,
    name,
    ext,
    kind: ext === "ycd" ? "clip" : ext === "ytd" ? "texture" : "model",
    bytes,
    streamed,
  };
}

function resource(name: string, assets: AssetFile[], missing: string[] = []): ResourceInfo {
  return { name, path: `/server/resources/${name}`, relPath: `resources/${name}`, manifest: "fxmanifest", assets, missing, scriptFiles: 1 };
}

function workspace(resources: ResourceInfo[]): WorkspaceInfo {
  const assets = resources.flatMap((r) => r.assets);
  return {
    root: "/server",
    name: "server",
    resources,
    assets,
    textureFiles: [],
    typeFiles: [],
    totalBytes: assets.reduce((sum, a) => sum + a.bytes, 0),
    assetBytes: 0,
    scannedAt: Date.now(),
  };
}

describe("stream audit", () => {
  it("reports a file over the memory budget", () => {
    const report = auditWorkspace(workspace([resource("big", [asset("resources/big/stream/huge.ytd", 20 * 1024 * 1024)])]));
    expect(report.findings.map((f) => f.rule)).toContain("stream-over-budget");
    expect(report.counts.warning).toBeGreaterThan(0);
  });

  it("reports one name streamed by two resources", () => {
    const report = auditWorkspace(
      workspace([
        resource("a", [asset("resources/a/stream/adder.yft", 10)]),
        resource("b", [asset("resources/b/stream/adder.yft", 10)]),
      ]),
    );
    const finding = report.findings.find((f) => f.rule === "duplicate-stream-name");
    expect(finding?.message).toContain("adder.yft");
    expect(finding?.message).toContain("a and b");
  });

  it("does not call a shared name inside one resource a duplicate", () => {
    const report = auditWorkspace(workspace([resource("a", [asset("resources/a/stream/adder.yft", 10)])]));
    expect(report.findings.find((f) => f.rule === "duplicate-stream-name")).toBeUndefined();
  });

  it("reports the same name twice in one resource as an error", () => {
    const report = auditWorkspace(
      workspace([resource("a", [asset("resources/a/stream/x.ydr", 10), asset("resources/a/stream/x.ydr", 10)])]),
    );
    expect(report.counts.error).toBe(1);
    expect(report.findings[0].severity).toBe("error");
  });

  it("reports empty files, missing manifest entries and odd names", () => {
    const report = auditWorkspace(
      workspace([resource("a", [asset("resources/a/stream/Empty YDR.ydr", 0)], ["data/gone.meta"])]),
    );
    const rules = report.findings.map((f) => f.rule);
    expect(rules).toContain("empty-file");
    expect(rules).toContain("manifest-missing-file");
    expect(rules).toContain("stream-name-case");
  });

  it("notes clips that sit in stream/", () => {
    const report = auditWorkspace(workspace([resource("a", [asset("resources/a/stream/walk.ycd", 10)])]));
    expect(report.findings.map((f) => f.rule)).toContain("clip-in-stream");
  });

  it("sorts errors before warnings before notes", () => {
    const report = auditWorkspace(
      workspace([
        resource(
          "a",
          [asset("resources/a/stream/huge.ytd", 30 * 1024 * 1024), asset("resources/a/stream/zero.ydr", 0)],
          ["nope.meta"],
        ),
      ]),
    );
    const order = report.findings.map((f) => f.severity);
    const firstWarning = order.indexOf("warning");
    const lastError = order.lastIndexOf("error");
    expect(lastError).toBeLessThan(firstWarning === -1 ? order.length : firstWarning);
  });

  it("says nothing when the workspace is clean", () => {
    const report = auditWorkspace(workspace([resource("a", [asset("resources/a/stream/clean.ydr", 1000)])]));
    expect(report.findings).toHaveLength(0);
    expect(report.counts).toEqual({ error: 0, warning: 0, info: 0 });
  });
});
