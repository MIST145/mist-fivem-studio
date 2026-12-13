import { useMemo, useState } from "react";
import type { AuditReport, Severity } from "../../shared/types";
import { formatBytes } from "../decode";

interface Props {
  report: AuditReport;
  onClose: () => void;
}

const LABELS: Record<Severity, string> = { error: "Errors", warning: "Warnings", info: "Notes" };

export function AuditPanel({ report, onClose }: Props) {
  const [filter, setFilter] = useState<Severity | "all">("all");
  const findings = useMemo(
    () => (filter === "all" ? report.findings : report.findings.filter((f) => f.severity === filter)),
    [report.findings, filter],
  );

  return (
    <div className="modal-backdrop" onClick={onClose} role="presentation">
      <div className="modal" onClick={(event) => event.stopPropagation()} role="dialog" aria-modal="true">
        <header className="modal-head">
          <div>
            <h2>Stream audit</h2>
            <p className="modal-sub">
              {report.filesScanned} files, {formatBytes(report.bytesScanned)} scanned in{" "}
              {report.root.split(/[\\/]/).pop()}
            </p>
          </div>
          <button className="button button-quiet" onClick={onClose}>
            Close
          </button>
        </header>

        <div className="modal-filters">
          <button className={`chip ${filter === "all" ? "is-selected" : ""}`} onClick={() => setFilter("all")}>
            All <small>{report.findings.length}</small>
          </button>
          {(["error", "warning", "info"] as Severity[]).map((severity) => (
            <button
              key={severity}
              className={`chip chip-${severity} ${filter === severity ? "is-selected" : ""}`}
              onClick={() => setFilter(severity)}
            >
              {LABELS[severity]} <small>{report.counts[severity]}</small>
            </button>
          ))}
        </div>

        <div className="modal-body">
          {findings.length === 0 && (
            <p className="modal-empty">
              Nothing to report. Every stream name is unique, every manifest entry exists and no file is over the
              memory budget.
            </p>
          )}
          <ul className="findings">
            {findings.map((finding, index) => (
              <li key={index} className={`finding finding-${finding.severity}`}>
                <span className="finding-rule">{finding.rule}</span>
                <p>{finding.message}</p>
                {finding.relPath && <span className="finding-path">{finding.relPath}</span>}
              </li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  );
}
