// Which texture dictionary a model draws from.
//
// A drawable can carry its own textures, and many do. The rest ask a `.ytd` by
// name, and the name is not always the model's: a map prop streamed as
// `v_ret_fh_bench.ydr` may read `v_ret_furniture.ytd`. The archetype in the
// `.ytyp` is the only place that says so, which is why it is asked first.
import path from "node:path";
import type { ArchetypeRef, TextureSource } from "../shared/types";

export interface TextureFile {
  path: string;
  stem: string;
  resource: string;
}

export interface ResolveInput {
  assetPath: string;
  /** Textures the drawable carries itself. */
  embedded: number;
  /** The resource the model belongs to, so its own dictionary wins. */
  resource: string;
  textureFiles: TextureFile[];
  archetypes: ArchetypeRef[];
}

const stemOf = (file: string) => path.basename(file, path.extname(file));
const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/** The `.ytd` a model should be drawn with, and why. */
export interface DictionaryCandidate {
  path: string;
  names: string[] | null;
}

/**
 * The dictionary that actually holds this model's texture, when the file name
 * says nothing. A prop called `prop_bench` often lives in `props_shared.ytd`, and
 * a server may ship the dictionary in another resource, so the only reliable
 * answer is to look inside the files.
 */
export function pickDictionaryByContent(candidates: DictionaryCandidate[], stem: string): string | null {
  const wanted = stem.toLowerCase();
  const usable = candidates.filter((candidate) => candidate.names && candidate.names.length > 0);
  const exact = usable.find((candidate) => candidate.names!.some((name) => name.toLowerCase() === wanted));
  if (exact) return exact.path;
  const prefixed = usable.find((candidate) =>
    candidate.names!.some((name) => name.toLowerCase().startsWith(wanted)),
  );
  return prefixed ? prefixed.path : null;
}

export function resolveTexture(input: ResolveInput): TextureSource {
  const stem = stemOf(input.assetPath);
  const folder = path.dirname(input.assetPath);
  const dictionaries = input.textureFiles;

  if (input.embedded > 0) {
    return {
      path: input.assetPath,
      source: "embedded",
      detail: `${input.embedded} texture${input.embedded === 1 ? "" : "s"} embedded in the model`,
    };
  }

  // The archetype says which dictionary the prop is made of; trust it over the
  // file name, but only when that dictionary is actually here.
  const archetype =
    input.archetypes.find((a) => a.assetName && same(a.assetName, stem)) ??
    input.archetypes.find((a) => same(a.name, stem));
  if (archetype?.textureDictionary) {
    const dictionary = archetype.textureDictionary;
    const match =
      dictionaries.find((t) => same(t.stem, dictionary) && t.resource === archetype.resource) ??
      dictionaries.find((t) => same(t.stem, dictionary));
    if (match) {
      return {
        path: match.path,
        source: "archetype",
        detail: `${dictionary}.ytd, named by archetype ${archetype.name}`,
        archetype: archetype.name,
        dictionary,
      };
    }
  }

  // Next to the model, under its own name: the commonest case of all.
  const sibling = dictionaries.find((t) => same(t.stem, stem) && path.dirname(t.path) === folder);
  if (sibling) {
    return { path: sibling.path, source: "sibling", detail: `${path.basename(sibling.path)} beside the model` };
  }

  // Anywhere in the workspace, if the two were shipped apart.
  const anywhere = dictionaries.find((t) => same(t.stem, stem));
  if (anywhere) {
    return {
      path: anywhere.path,
      source: "workspace",
      detail: `${path.basename(anywhere.path)}, found elsewhere in the workspace`,
    };
  }

  return {
    path: null,
    source: "none",
    detail: archetype?.textureDictionary
      ? `archetype ${archetype.name} names ${archetype.textureDictionary}.ytd, which is not in this workspace`
      : "no texture dictionary names this model",
  };
}

/** The dictionaries worth offering for this model, best first. */
export function textureCandidates(input: ResolveInput): { path: string; name: string; source: TextureSource["source"] }[] {
  const stem = stemOf(input.assetPath);
  const folder = path.dirname(input.assetPath);
  const archetype = input.archetypes.find((a) => a.assetName && same(a.assetName, stem));
  const names = new Set([stem.toLowerCase()]);
  if (archetype?.textureDictionary) names.add(archetype.textureDictionary.toLowerCase());

  const out: { path: string; name: string; source: TextureSource["source"] }[] = [];
  for (const file of input.textureFiles) {
    if (!names.has(file.stem.toLowerCase())) continue;
    const source = same(file.stem, stem) ? (path.dirname(file.path) === folder ? "sibling" : "workspace") : "archetype";
    out.push({ path: file.path, name: path.basename(file.path), source });
  }
  // Everything else in the same folder, so a wrongly named dictionary is one
  // click away rather than a dead end.
  for (const file of input.textureFiles) {
    if (names.has(file.stem.toLowerCase())) continue;
    if (path.dirname(file.path) !== folder) continue;
    out.push({ path: file.path, name: path.basename(file.path), source: "workspace" });
  }
  return out;
}

/**
 * Suffixes that mark a texture as something other than the surface colour: a
 * normal map, a specular map, a height map, a mask. Painting one of those over a
 * model is what makes it look wrong, so they are only used when nothing else is
 * in the dictionary.
 */
const NOT_COLOUR = ["_n", "_nh", "_nrm", "_nml", "_s", "_spec", "_h", "_height", "_msk", "_mask", "_e", "_em"];

export function looksLikeColourMap(name: string): boolean {
  const lower = name.toLowerCase();
  return !NOT_COLOUR.some((suffix) => lower.endsWith(suffix));
}

/**
 * Which texture inside a dictionary belongs to this model. The file's own name
 * wins, then a name that contains it, then the first texture that is not a
 * normal or specular map.
 */
export function pickTextureIndex(modelStem: string, textureNames: string[]): number {
  const wanted = modelStem.toLowerCase();
  const names = textureNames.map((name) => name.toLowerCase());
  if (names.length === 0) return 0;

  const exact = names.findIndex((name) => name === wanted);
  if (exact >= 0) return exact;

  const contained = names.findIndex((name) => name.includes(wanted) && looksLikeColourMap(name));
  if (contained >= 0) return contained;

  const colour = names.findIndex(looksLikeColourMap);
  if (colour >= 0) return colour;

  return 0;
}
