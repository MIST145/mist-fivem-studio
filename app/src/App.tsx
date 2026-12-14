import { useCallback, useEffect, useRef, useState } from "react";
import type { ArchetypeRef, AssetFile, AuditReport, EngineStatus, WorkspaceInfo } from "../shared/types";
import { api, reason } from "./api";
import { Sidebar } from "./components/Sidebar";
import { AssetView } from "./components/AssetView";
import { Inspector } from "./components/Inspector";
import { AuditPanel } from "./components/AuditPanel";
import { Welcome } from "./components/Welcome";
import { PhotoPanel } from "./components/PhotoPanel";
import { formatBytes, formatCount, plural } from "./decode";

export function App() {
  const [workspace, setWorkspace] = useState<WorkspaceInfo | null>(null);
  const [selected, setSelected] = useState<AssetFile | null>(null);
  const [audit, setAudit] = useState<AuditReport | null>(null);
  const [engine, setEngine] = useState<EngineStatus | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [archetypes, setArchetypes] = useState<ArchetypeRef[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [shooting, setShooting] = useState(false);
  const selectedRef = useRef<AssetFile | null>(null);
  selectedRef.current = selected;

  const open = useCallback(async () => {
    setBusy("Reading the folder…");
    setError(null);
    try {
      const result = await api.pickWorkspace();
      if (result) {
        setWorkspace(result);
        setSelected(null);
        setAudit(null);
      }
    } catch (failure) {
      setError(reason(failure));
    } finally {
      setBusy(null);
    }
  }, []);

  const rescan = useCallback(async () => {
    if (!workspace) return;
    setBusy("Rescanning…");
    try {
      const fresh = await api.openWorkspace(workspace.root);
      setWorkspace(fresh);
      const keep = selectedRef.current;
      if (keep) {
        const again = fresh.assets.find((a) => a.path === keep.path) ?? null;
        setSelected(again);
      }
    } catch (failure) {
      setError(reason(failure));
    } finally {
      setBusy(null);
    }
  }, [workspace]);

  const runAudit = useCallback(async () => {
    if (!workspace) return;
    setBusy("Checking stream folders…");
    try {
      setAudit(await api.audit(workspace.root));
    } catch (failure) {
      setError(reason(failure));
    } finally {
      setBusy(null);
    }
  }, [workspace]);

  const exportModel = useCallback(async () => {
    const asset = selectedRef.current;
    if (!asset) return;
    setBusy("Exporting glTF…");
    try {
      const result = await api.exportGlb(asset.path, 0, 0);
      if (result) {
        setError(null);
        setNotice(
          `Exported ${formatCount(result.triangles)} triangles and ${result.textures} ${
            result.textures === 1 ? "texture" : "textures"
          } to ${result.path.split(/[\\/]/).pop()}.`,
        );
      }
    } catch (failure) {
      setError(reason(failure));
    } finally {
      setBusy(null);
    }
  }, []);

  const [notice, setNotice] = useState<string | null>(null);

  // Props come from the workspace's ytyp files, read by the engine once per
  // scan; a workspace without them simply has no Props section.
  useEffect(() => {
    if (!workspace) {
      setArchetypes([]);
      return;
    }
    let cancelled = false;
    api
      .archetypes()
      .then((list) => {
        if (!cancelled) setArchetypes(list);
      })
      .catch(() => {
        if (!cancelled) setArchetypes([]);
      });
    return () => {
      cancelled = true;
    };
  }, [workspace]);
  const [pendingStart, setPendingStart] = useState<string | null>(null);

  useEffect(() => {
    if (!pendingStart || !workspace) return;
    const match = workspace.assets.find((asset) => asset.path === pendingStart);
    if (match) setSelected(match);
    setPendingStart(null);
  }, [pendingStart, workspace]);

  useEffect(() => {
    // A folder opened on start (`MIST_OPEN_WORKSPACE`) or from a previous run.
    api
      .currentWorkspace()
      .then((existing) => {
        if (existing) setWorkspace((current) => current ?? existing);
      })
      .catch(() => undefined);
    api
      .startAsset()
      .then((startPath) => {
        if (!startPath) return;
        setSelected((current) => current ?? null);
        setPendingStart(startPath);
      })
      .catch(() => undefined);
    api.engineStatus().then(setEngine).catch((failure) => setError(reason(failure)));
    const offOpen = api.onMenu("open", () => void open());
    const offRescan = api.onMenu("rescan", () => void rescan());
    const offAudit = api.onMenu("audit", () => void runAudit());
    const offExport = api.onMenu("export", () => void exportModel());
    return () => {
      offOpen();
      offRescan();
      offAudit();
      offExport();
    };
  }, [open, rescan, runAudit, exportModel]);

  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(null), 6000);
    return () => clearTimeout(timer);
  }, [notice]);

  const counts = workspace
    ? {
        models: workspace.assets.filter((a) => a.kind === "model").length,
        textures: workspace.assets.filter((a) => a.kind === "texture").length,
        clips: workspace.assets.filter((a) => a.kind === "clip").length,
      }
    : null;

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">
          <span className="brand-mark">MIST</span>
          <span className="brand-name">FiveM Studio</span>
        </div>
        <div className="topbar-path" title={workspace?.root ?? ""}>
          {workspace ? (
            <>
              <span className="path-name">{workspace.name}</span>
              <span className="path-meta">
                {workspace.resources.length} {workspace.resources.length === 1 ? "resource" : "resources"} ·{" "}
                {formatCount(workspace.assets.length)} assets · {formatBytes(workspace.assetBytes)}
              </span>
            </>
          ) : (
            <span className="path-meta">No folder open</span>
          )}
        </div>
        <div className="topbar-actions">
          <button className="button" onClick={() => void open()}>
            Open folder
          </button>
          <button className="button" onClick={() => void rescan()} disabled={!workspace}>
            Rescan
          </button>
          <button className="button" onClick={() => void runAudit()} disabled={!workspace}>
            Stream audit
          </button>
          <button className="button" onClick={() => setShooting(true)} disabled={!workspace}>
            Photograph props
          </button>
          <button className="button" onClick={() => void exportModel()} disabled={!selected || selected.kind !== "model"}>
            Export glTF
          </button>
        </div>
      </header>

      <div className="body">
        <Sidebar
          workspace={workspace}
          selected={selected}
          query={query}
          onQuery={setQuery}
          onSelect={setSelected}
          counts={counts}
          archetypes={archetypes}
          onOpenProp={(archetype) => {
            const wanted = (archetype.assetName ?? archetype.name).toLowerCase();
            const match =
              workspace?.assets.find((asset) => asset.kind === "model" && stemOf(asset.name) === wanted) ??
              workspace?.assets.find((asset) => asset.kind === "model" && stemOf(asset.name) === archetype.name.toLowerCase());
            if (match) setSelected(match);
            else setNotice(`No drawable named ${archetype.assetName ?? archetype.name} is in this workspace.`);
          }}
        />
        <main className="stage">
          {workspace && selected ? (
            <AssetView asset={selected} />
          ) : (
            <Welcome workspace={workspace} onOpen={() => void open()} onAudit={() => void runAudit()} />
          )}
          {shooting && workspace && (
            <PhotoPanel
              workspace={workspace}
              props={archetypes.filter((a) => a.assetType === "drawable" || a.assetType === "fragment").length}
              onClose={() => setShooting(false)}
            />
          )}
          {busy && <div className="busy">{busy}</div>}
          {error && (
            <div className="toast toast-error" role="alert">
              <span>{error}</span>
              <button className="toast-close" onClick={() => setError(null)} aria-label="Dismiss">
                ×
              </button>
            </div>
          )}
          {notice && !error && (
            <div className="toast" role="status">
              <span>{notice}</span>
              <button className="toast-close" onClick={() => setNotice(null)} aria-label="Dismiss">
                ×
              </button>
            </div>
          )}
        </main>
        <Inspector asset={selected} workspace={workspace} />
      </div>

      {audit && <AuditPanel report={audit} onClose={() => setAudit(null)} />}

      <footer className="statusbar">
        <span className={`dot ${engine?.running ? "dot-ok" : "dot-bad"}`} />
        <span>
          {engine?.running
            ? `Asset engine ${engine.version ?? ""} ready`
            : `Asset engine unavailable${engine?.error ? `: ${engine.error}` : ""}`}
        </span>
        <span className="statusbar-spacer" />
        {counts && (
          <span>
            {plural(counts.models, "model", "models")} ·{" "}
            {plural(counts.textures, "texture dictionary", "texture dictionaries")} ·{" "}
            {plural(counts.clips, "clip dictionary", "clip dictionaries")}
          </span>
        )}
      </footer>
    </div>
  );
}

/** `prop_bench.ydr` -> `prop_bench`, for matching archetypes to files. */
function stemOf(name: string): string {
  return name.replace(/\.[^.]+$/, "").toLowerCase();
}
