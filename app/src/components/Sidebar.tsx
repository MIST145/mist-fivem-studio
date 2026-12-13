import { useMemo, useState } from "react";
import type { AssetFile, WorkspaceInfo } from "../../shared/types";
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
}

export function Sidebar({ workspace, selected, query, onQuery, onSelect, counts }: Props) {
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});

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
