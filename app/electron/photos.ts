// Planning a photo shoot: which props to render, what to call each file, and
// the index that records what was photographed. Pure functions, so the plan
// and the names can be tested without rendering anything.
import path from "node:path";
import type { ArchetypeRef, AssetFile, PhotoSkip, PhotoTarget } from "../shared/types";

export interface PlanInput {
  assets: AssetFile[];
  archetypes: ArchetypeRef[];
  scope: "props" | "models";
}

export interface Plan {
  targets: PhotoTarget[];
  skipped: PhotoSkip[];
}

const MODEL_EXTENSIONS = new Set(["ydr", "yft", "ydd"]);

/** The drawable name a model file is expected to hold, from its file name. */
export function stemOf(filePath: string): string {
  return path.basename(filePath, path.extname(filePath));
}

/**
 * Props are what a server actually spawns, so an archetype is the better unit
 * than a file. A model with no archetype still gets its photo in `models` mode.
 */
export function planPhotos(input: PlanInput): Plan {
  const skipped: PhotoSkip[] = [];
  const targets: PhotoTarget[] = [];
  const seen = new Set<string>();

  if (input.scope === "models") {
    for (const asset of input.assets) {
      if (!MODEL_EXTENSIONS.has(asset.ext)) continue;
      targets.push({
        name: stemOf(asset.path),
        path: asset.path,
        relPath: asset.relPath,
        drawable: 0,
        lod: 0,
        archetype: null,
        textureDictionary: null,
      });
      seen.add(asset.path);
    }
  } else {
    const byStem = new Map<string, AssetFile>();
    for (const asset of input.assets) {
      if (!MODEL_EXTENSIONS.has(asset.ext)) continue;
      const stem = stemOf(asset.path).toLowerCase();
      if (!byStem.has(stem)) byStem.set(stem, asset);
    }
    for (const archetype of input.archetypes) {
      if (archetype.assetType !== "drawable" && archetype.assetType !== "fragment") continue;
      const wanted = (archetype.assetName ?? archetype.name).toLowerCase();
      const asset = byStem.get(wanted);
      if (!asset) {
        skipped.push({ name: archetype.name, reason: `${wanted} is not in this workspace` });
        continue;
      }
      if (seen.has(asset.path)) continue;
      seen.add(asset.path);
      targets.push({
        name: archetype.name,
        path: asset.path,
        relPath: asset.relPath,
        drawable: 0,
        lod: 0,
        archetype: archetype.name,
        textureDictionary: archetype.textureDictionary,
      });
    }
  }

  targets.sort((a, b) => a.name.localeCompare(b.name));
  return { targets, skipped };
}

/** A file name that survives Windows, macOS and a shell. */
export function photoFileName(name: string, taken: Set<string>): string {
  const clean =
    name
      .replace(/[^A-Za-z0-9._-]+/g, "_")
      .replace(/^[._]+/, "")
      .slice(0, 80) || "prop";
  let candidate = `${clean}.png`;
  let n = 2;
  while (taken.has(candidate.toLowerCase())) candidate = `${clean}_${n++}.png`;
  taken.add(candidate.toLowerCase());
  return candidate;
}

export interface IndexRow {
  name: string;
  photo: string;
  file: string;
  archetype: string | null;
  textureDictionary: string | null;
}

/** The `index.csv` a spreadsheet or a shop script can read. */
export function indexCsv(rows: IndexRow[]): string {
  const escape = (value: string) => (/[",\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value);
  const lines = ["name,photo,file,archetype,texture_dictionary"];
  for (const row of rows) {
    lines.push(
      [row.name, row.photo, row.file, row.archetype ?? "", row.textureDictionary ?? ""].map(escape).join(","),
    );
  }
  return `${lines.join("\n")}\n`;
}
