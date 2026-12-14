// The photo panel: pick a folder, a size and what to photograph, then watch it
// run. The numbers shown are the ones the shoot reports, never estimates.
import { useEffect, useState } from "react";
import type { PhotoProgress, PhotoReport, WorkspaceInfo } from "../../shared/types";
import { api, reason } from "../api";

interface Props {
  workspace: WorkspaceInfo;
  props: number;
  onClose: () => void;
}

export function PhotoPanel({ workspace, props, onClose }: Props) {
  const [outDir, setOutDir] = useState<string>(`${workspace.root}/prop-photos`);
  const [size, setSize] = useState(1024);
  const [scope, setScope] = useState<"props" | "models">(props > 0 ? "props" : "models");
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState<PhotoProgress | null>(null);
  const [report, setReport] = useState<PhotoReport | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => api.onPhotoProgress(setProgress), []);

  const start = async () => {
    setRunning(true);
    setError(null);
    setReport(null);
    setProgress(null);
    try {
      setReport(await api.photos({ outDir, size, scope }));
    } catch (failure) {
      setError(reason(failure));
    } finally {
      setRunning(false);
    }
  };

  const pick = async () => {
    const chosen = await api.choosePhotoFolder();
    if (chosen) setOutDir(chosen);
  };

  return (
    <div className="panel-backdrop" onClick={() => !running && onClose()}>
      <div className="panel" onClick={(event) => event.stopPropagation()}>
        <header className="panel-head">
          <h2>Photograph props</h2>
          <button className="panel-close" onClick={onClose} disabled={running} title="Close">
            ×
          </button>
        </header>

        <p className="panel-lede">
          Every prop is drawn by the same viewer, framed to its own bounds, with the texture dictionary it resolves to.
          One PNG per prop plus <code>index.json</code> and <code>index.csv</code>.
        </p>

        <label className="field">
          <span>Folder</span>
          <div className="field-row">
            <input value={outDir} onChange={(event) => setOutDir(event.target.value)} spellCheck={false} disabled={running} />
            <button className="button" onClick={() => void pick()} disabled={running}>
              Choose
            </button>
          </div>
        </label>

        <div className="field-row field-split">
          <label className="field">
            <span>Size</span>
            <select value={size} onChange={(event) => setSize(Number(event.target.value))} disabled={running}>
              <option value={512}>512 × 512</option>
              <option value={1024}>1024 × 1024</option>
              <option value={2048}>2048 × 2048</option>
            </select>
          </label>
          <label className="field">
            <span>What to shoot</span>
            <select value={scope} onChange={(event) => setScope(event.target.value as "props" | "models")} disabled={running}>
              <option value="props">Props named by an archetype{props > 0 ? ` (${props})` : " (none found)"}</option>
              <option value="models">Every model file</option>
            </select>
          </label>
        </div>

        {running && (
          <div className="shoot-progress">
            <div className="shoot-bar">
              <div
                className="shoot-bar-fill"
                style={{ width: progress ? `${Math.round((progress.done / Math.max(progress.total, 1)) * 100)}%` : "0%" }}
              />
            </div>
            <p>
              {progress
                ? `${progress.done} of ${progress.total} · ${progress.name}`
                : "Starting the render window…"}
            </p>
            <button className="button" onClick={() => void api.cancelPhotos()}>
              Stop
            </button>
          </div>
        )}

        {report && (
          <div className="shoot-report">
            <p>
              {report.written} photo{report.written === 1 ? "" : "s"} written to <code>{report.outDir}</code> in{" "}
              {report.seconds}s{report.cancelled ? ", stopped early" : ""}.
            </p>
            {report.skipped.length > 0 && (
              <p className="panel-muted">
                {report.skipped.length} skipped: {report.skipped.slice(0, 4).map((item) => `${item.name} (${item.reason})`).join(", ")}
                {report.skipped.length > 4 ? "…" : ""}
              </p>
            )}
            {report.failed.length > 0 && (
              <p className="panel-bad">
                {report.failed.length} failed: {report.failed.slice(0, 4).map((item) => `${item.name} (${item.reason})`).join(", ")}
              </p>
            )}
            <button className="button" onClick={() => void api.revealInFolder(report.outDir)}>
              Open the folder
            </button>
          </div>
        )}

        {error && <p className="panel-bad">{error}</p>}

        {!running && !report && (
          <div className="panel-actions">
            <button className="button button-primary" onClick={() => void start()}>
              Start
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
