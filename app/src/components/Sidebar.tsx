import { useMemo, useState } from "react";
import type { ArchetypeRef, AssetFile, WorkspaceInfo } from "../../shared/types";
import { formatBytes } from "../decode";

const KIND_LABEL: Record<string, string> = {
  model: "model",
  texture: "textures",
  clip: "clips",
  collision: "collision",
  map: "map",
  archetype: "archetype",
  unknown: "other",
};

interface Props {
  workspace: WorkspaceInfo | null;
  selected: AssetFile | null;
  query: string;
  onQuery: (value: string) => void;
  onSelect: (asset: AssetFile) => void;
  counts: { models: number; textures: number; clips: number } | null;
  archetypes: ArchetypeRef[];
  onOpenProp: (archetype: ArchetypeRef) => void;
}

export function Sidebar({ workspace, selected, query, onQuery, onSelect, counts, archetypes, onOpenProp }: Props) {
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const [propsOpen, setPropsOpen] = useState(false);

  const groups = useMemo(() => {
    if (!workspace) return [];
    const needle = query.trim().toLowerCase();
    return workspace.resources
      .map((resource) => ({
        resource,
        assets: resource.assets.filter(
          (asset) => !needle || asset.relPath.toLowerCase().includes(needle) || asset.name.toLowerCase().includes(needle),
        ),
      }))
      .filter((group) => group.assets.length > 0 || !needle);
  }, [workspace, query]);

  // Props by the name scripts use, not by file name: an archetype is what a
  // server actually spawns.
  const props = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return archetypes;
    return archetypes.filter(
      (archetype) =>
        archetype.name.toLowerCase().includes(needle) ||
        (archetype.assetName ?? "").toLowerCase().includes(needle) ||
        (archetype.textureDictionary ?? "").toLowerCase().includes(needle),
    );
  }, [archetypes, query]);

  if (!workspace) {
    return (
      <aside className="sidebar">
        <div className="sidebar-empty">
          <p>Open your server folder to list its resources and stream files.</p>
        </div>
      </aside>
    );
  }

  return (
    <aside className="sidebar">
      <div className="sidebar-head">
        <input
          className="search"
          type="search"
          placeholder="Filter assets"
          value={query}
          onChange={(event) => onQuery(event.target.value)}
          spellCheck={false}
        />
        {counts && (
          <div className="sidebar-counts">
            <span>{counts.models} models</span>
            <span>{counts.textures} textures</span>
            <span>{counts.clips} clips</span>
          </div>
        )}
      </div>
      <div className="tree">
        {archetypes.length > 0 && (
          <section className="tree-group">
            <button className="tree-resource" onClick={() => setPropsOpen(!propsOpen)} title="Archetypes from the workspace's ytyp files">
              <span className={`chevron ${propsOpen ? "" : "chevron-closed"}`}>▾</span>
              <span className="tree-name">Props</span>
              <span className="tree-badge">{props.length}</span>
            </button>
            {propsOpen && (
              <ul className="tree-assets">
                {props.slice(0, 400).map((archetype) => (
                  <li key={`${archetype.file}:${archetype.name}`}>
                    <button
                      className="tree-asset"
                      onClick={() => onOpenProp(archetype)}
                      title={`${archetype.name}\n${archetype.assetType} · ${archetype.textureDictionary ?? "no texture dictionary"}\n${archetype.file}`}
                    >
                      <span className="kind kind-archetype">{archetype.assetType.slice(0, 8)}</span>
                      <span className="asset-name">{archetype.name}</span>
                      <span className="asset-size">{archetype.textureDictionary ?? "—"}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}
        {groups.length === 0 && <p className="sidebar-empty">No asset matches that filter.</p>}
        {groups.map(({ resource, assets }) => {
          const isCollapsed = collapsed[resource.relPath] ?? false;
          return (
            <section className="tree-group" key={resource.relPath}>
              <button
                className="tree-resource"
                onClick={() => setCollapsed({ ...collapsed, [resource.relPath]: !isCollapsed })}
                title={resource.relPath}
              >
                <span className={`chevron ${isCollapsed ? "chevron-closed" : ""}`}>▾</span>
                <span className="tree-name">{resource.name}</span>
                <span className="tree-badge">{assets.length}</span>
              </button>
              {!isCollapsed && (
                <ul className="tree-assets">
                  {assets.map((asset) => (
                    <li key={asset.path}>
                      <button
                        className={`tree-asset ${selected?.path === asset.path ? "is-selected" : ""}`}
                        onClick={() => onSelect(asset)}
                        title={asset.relPath}
                      >
                        <span className={`kind kind-${asset.kind}`}>{KIND_LABEL[asset.kind] ?? asset.ext}</span>
                        <span className="asset-name">{asset.name}</span>
                        <span className="asset-size">{formatBytes(asset.bytes)}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          );
        })}
      </div>
    </aside>
  );
}
