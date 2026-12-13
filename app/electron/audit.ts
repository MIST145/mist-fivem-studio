// The stream audit: the mistakes that cost a server frames, memory or a
// download. Pure functions over a scanned workspace, so every rule is tested.
import path from "node:path";
import type { AuditReport, Finding, WorkspaceInfo } from "../shared/types";
import { READABLE_EXTENSIONS, STREAM_MEMORY_LIMIT } from "./workspace";

/** FiveM streams files by lower-case name; anything else can miss on load. */
const STREAM_NAME = /^[a-z0-9_.+-]+$/;

export function auditWorkspace(workspace: WorkspaceInfo): AuditReport {
  const findings: Finding[] = [];

  // Files a manifest lists but the disk does not have.
  for (const resource of workspace.resources) {
    for (const entry of resource.missing) {
      findings.push({
        severity: "error",
        rule: "manifest-missing-file",
        message: `The manifest lists "${entry}" but the file is not in the resource.`,
        resource: resource.name,
        relPath: resource.relPath,
      });
    }
  }

  // One stream file over the memory budget, and files that are not assets.
  for (const asset of workspace.assets) {
    if (asset.bytes === 0) {
      findings.push({
        severity: "error",
        rule: "empty-file",
        message: `${asset.name} is empty (0 bytes), so the game cannot load it.`,
        relPath: asset.relPath,
      });
    }
    if (asset.bytes > STREAM_MEMORY_LIMIT) {
      const mib = (asset.bytes / 1024 / 1024).toFixed(1);
      findings.push({
        severity: "warning",
        rule: "stream-over-budget",
        message: `${asset.name} is ${mib} MiB, over FiveM's ${STREAM_MEMORY_LIMIT / 1024 / 1024} MiB stream memory warning.`,
        relPath: asset.relPath,
      });
    }
    if (asset.streamed && !STREAM_NAME.test(asset.name)) {
      findings.push({
        severity: "info",
        rule: "stream-name-case",
        message: `${asset.name} has upper-case letters or spaces; FiveM streams names in lower case, so it can be requested under a name that never matches.`,
        relPath: asset.relPath,
      });
    }
    if (asset.ext === "ycd") {
      findings.push({
        severity: "info",
        rule: "clip-in-stream",
        message: `${asset.name} is a clip dictionary inside stream/: clips are loaded from the resource's files, not streamed, so this copy is dead weight.`,
        relPath: asset.relPath,
      });
    }
  }

  // The same file name streamed by two resources: the game keeps one of them.
  const byName = new Map<string, { relPath: string; resource: string }[]>();
  for (const resource of workspace.resources) {
    for (const asset of resource.assets) {
      if (!asset.streamed) continue;
      const key = asset.name.toLowerCase();
      const list = byName.get(key) ?? [];
      list.push({ relPath: asset.relPath, resource: resource.name });
      byName.set(key, list);
    }
  }
  for (const [name, owners] of byName) {
    const resources = new Set(owners.map((o) => o.resource));
    if (resources.size < 2) continue;
    findings.push({
      severity: "warning",
      rule: "duplicate-stream-name",
      message: `${name} is streamed by ${[...resources].join(" and ")}; only one of them loads.`,
      relPath: owners[0].relPath,
    });
  }

  // The same name twice inside one resource's stream folder.
  for (const resource of workspace.resources) {
    const seen = new Map<string, string>();
    for (const asset of resource.assets.filter((a) => a.streamed)) {
      const key = asset.name.toLowerCase();
      const first = seen.get(key);
      if (first) {
        findings.push({
          severity: "error",
          rule: "duplicate-in-resource",
          message: `${asset.name} appears twice in ${resource.name} (${first} and ${asset.relPath}); the second copy shadows the first.`,
          relPath: asset.relPath,
          resource: resource.name,
        });
      } else {
        seen.set(key, asset.relPath);
      }
    }
  }

  // Assets the engine cannot open, so the viewer cannot help with them.
  for (const resource of workspace.resources) {
    for (const asset of resource.assets) {
      if ((READABLE_EXTENSIONS as readonly string[]).includes(asset.ext)) continue;
      if (asset.kind === "unknown") continue;
      findings.push({
        severity: "info",
        rule: "no-viewer",
        message: `${asset.name} is a .${asset.ext} file; the viewer reads ${READABLE_EXTENSIONS.map((e) => `.${e}`).join(", ")}.`,
        relPath: asset.relPath,
        resource: resource.name,
      });
    }
  }

  // A resource whose name does not match its folder is a classic source of
  // `exports` and `ensure` failures.
  for (const resource of workspace.resources) {
    if (path.basename(resource.path) !== resource.name) {
      findings.push({
        severity: "info",
        rule: "resource-name",
        message: `The resource folder ${resource.relPath} is read as "${resource.name}"; scripts must use that name.`,
        resource: resource.name,
      });
    }
  }

  const counts = { error: 0, warning: 0, info: 0 };
  for (const finding of findings) counts[finding.severity]++;
  return {
    root: workspace.root,
    findings: findings.sort((a, b) => severityRank(a.severity) - severityRank(b.severity)),
    counts,
    filesScanned: workspace.assets.length,
    bytesScanned: workspace.totalBytes,
    checkedAt: Date.now(),
  };
}

function severityRank(severity: Finding["severity"]): number {
  return severity === "error" ? 0 : severity === "warning" ? 1 : 2;
}
