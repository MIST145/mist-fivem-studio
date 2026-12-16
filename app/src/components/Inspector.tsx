import { useEffect, useState } from "react";
import type { AssetFile, AssetInfo, WorkspaceInfo } from "../../shared/types";
import { api, reason } from "../api";
import { formatBytes, formatCount } from "../decode";

interface Props {
  asset: AssetFile | null;
  workspace: WorkspaceInfo | null;
}

export function Inspector({ asset, workspace }: Props) {
  const [info, setInfo] = useState<AssetInfo | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!asset) {
      setInfo(null);
      return;
    }
    let cancelled = false;
    setError(null);
    api
      .assetInfo(asset.path)
      .then((result) => {
        if (!cancelled) setInfo(result);
      })
      .catch((failure) => {
        if (!cancelled) setError(reason(failure));
      });
    return () => {
      cancelled = true;
    };
  }, [asset]);

  if (!asset) {
    return (
      <aside className="inspector">
        <h2 className="inspector-title">Inspector</h2>
        <p className="inspector-empty">
          {workspace
            ? "Pick a file on the left to see what is inside it."
            : "Open a server folder to begin."}
        </p>
      </aside>
    );
  }

  return (
    <aside className="inspector">
      <h2 className="inspector-title">Inspector</h2>
      <div className="inspector-asset">
        <strong>{asset.name}</strong>
        <span className="inspector-path">{asset.relPath}</span>
        <div className="inspector-tags">
          <span className={`kind kind-${asset.kind}`}>{asset.ext.toUpperCase()}</span>
          <span>{formatBytes(asset.bytes)}</span>
          <span>{asset.streamed ? "streamed" : "in resource"}</span>
        </div>
      </div>

      {error && <p className="inspector-empty">{error}</p>}
      {!info && !error && <p className="inspector-empty">Reading…</p>}

      {info?.kind === "model" && (
        <>
          <Section title="Drawables">
            {info.drawables.map((drawable, index) => (
              <div className="inspector-block" key={index}>
                <div className="inspector-row">
                  <span>{drawable.name ?? `drawable ${index}`}</span>
                  <span>{drawable.shaders} shaders</span>
                </div>
                {(drawable.shaderInfo?.length ?? 0) > 0 && (
                  <div className="inspector-row inspector-muted">
                    <span>Shaders</span>
                    <span>
                      {drawable.shaderInfo!
                        .map((shader) => shader.name ?? "unnamed")
                        .filter((name, index, all) => all.indexOf(name) === index)
                        .join(", ")}
                    </span>
                  </div>
                )}
                <table className="mini">
                  <thead>
                    <tr>
                      <th>LOD</th>
                      <th>Geom.</th>
                      <th>Tris</th>
                    </tr>
                  </thead>
                  <tbody>
                    {["high", "med", "low", "vlow"].map((label, lod) => {
                      const entry = drawable.lods[lod];
                      return (
                        <tr key={label}>
                          <td>{label}</td>
                          <td>{entry ? entry.geometries : "—"}</td>
                          <td>{entry ? formatCount(entry.triangles) : "—"}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
                <div className="inspector-row inspector-muted">
                  <span>Bounds</span>
                  <span>
                    {drawable.bounds.min.map((v) => v.toFixed(1)).join(", ")} →{" "}
                    {drawable.bounds.max.map((v) => v.toFixed(1)).join(", ")}
                  </span>
                </div>
                {drawable.textures.length > 0 && (
                  <>
                    <p className="inspector-label">Embedded textures</p>
                    <ul className="inspector-list">
                      {drawable.textures.slice(0, 12).map((texture, position) => (
                        <li key={position}>
                          <span>{texture.name ?? `texture ${position}`}</span>
                          <span className="inspector-muted">
                            {texture.width}×{texture.height} · {texture.format}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </>
                )}
              </div>
            ))}
          </Section>
        </>
      )}

      {info?.kind === "textures" && (
        <Section title={`Textures (${info.textures.length})`}>
          <ul className="inspector-list">
            {info.textures.slice(0, 60).map((texture, index) => (
              <li key={index}>
                <span>{texture.name ?? `texture ${index}`}</span>
                <span className="inspector-muted">
                  {texture.width}×{texture.height} · {texture.format}
                  {texture.bytes ? ` · ${formatBytes(texture.bytes)}` : ""}
                </span>
              </li>
            ))}
          </ul>
        </Section>
      )}

      {info?.kind === "clips" && (
        <Section title={`Clips (${info.clips.length})`}>
          <ul className="inspector-list">
            {info.clips.map((clip, index) => (
              <li key={index}>
                <span>{clip.name ?? `clip ${index}`}</span>
                <span className="inspector-muted">
                  {(clip.seconds ?? 0).toFixed(2)} s · {clip.parts} part{clip.parts === 1 ? "" : "s"}
                </span>
              </li>
            ))}
          </ul>
        </Section>
      )}

      {info?.kind === "archetypes" && (
        <Section title={`Archetypes (${info.archetypes.length})`}>
          <p className="inspector-muted">
            {info.format} map types{info.types ? ` · ${info.types}` : ""}
          </p>
          <ul className="inspector-list">
            {info.archetypes.slice(0, 200).map((archetype, index) => (
              <li key={`${archetype.name}:${index}`}>
                <span>{archetype.name}</span>
                <span className="inspector-muted">
                  {archetype.assetType} · {archetype.textureDictionary ?? "no texture dictionary"}
                </span>
              </li>
            ))}
          </ul>
        </Section>
      )}

      {(info?.kind === "escrow" || info?.kind === "unreadable" || info?.kind === "xml" || info?.kind === "empty") && (
        <p className="inspector-empty">
          {info.kind === "escrow"
            ? "Encrypted with FiveM Asset Escrow: the studio names it and never reads it."
            : info.kind === "unreadable"
              ? (info.reason ?? "Unreadable")
              : info.kind === "xml"
                ? "An XML export, not a game resource."
                : "An empty file."}
        </p>
      )}

      <div className="inspector-actions">
        <button className="button button-quiet" onClick={() => void api.revealInFolder(asset.path)}>
          Show in folder
        </button>
      </div>
    </aside>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="inspector-section">
      <h3>{title}</h3>
      {children}
    </section>
  );
}
