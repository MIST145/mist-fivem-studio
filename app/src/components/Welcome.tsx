import type { WorkspaceInfo } from "../../shared/types";
import banner from "../assets/banner.png";

interface Props {
  workspace: WorkspaceInfo | null;
  onOpen: () => void;
  onAudit: () => void;
}

export function Welcome({ workspace, onOpen, onAudit }: Props) {
  return (
    <div className="welcome">
      <div className="welcome-card">
        <img className="welcome-banner" src={banner} alt="MIST FiveM Studio: develop, analyze, visualize" />
        <p className="eyebrow">GTA V / FiveM asset studio</p>
        <h1>Look inside your stream files</h1>
        <p className="lede">
          Open a server folder and pick a model, texture dictionary or clip dictionary. The studio decodes the
          file itself: real vertices, real pixels, real animation channels.
        </p>
        <div className="welcome-actions">
          <button className="button button-primary" onClick={onOpen}>
            Open server folder
          </button>
          {workspace && (
            <button className="button" onClick={onAudit}>
              Run the stream audit
            </button>
          )}
        </div>
        <dl className="welcome-facts">
          <div>
            <dt>Models</dt>
            <dd>.ydr .yft .ydd with every LOD, shader count, bounds and embedded textures</dd>
          </div>
          <div>
            <dt>Textures</dt>
            <dd>.ytd decoded from BC1, BC2, BC3, BC4, BC5 and the uncompressed formats</dd>
          </div>
          <div>
            <dt>Clips</dt>
            <dd>.ycd dictionaries listed and played on the freemode ped skeleton</dd>
          </div>
          <div>
            <dt>Export</dt>
            <dd>Any LOD as a .glb with its textures embedded, ready for Blender or a web viewer</dd>
          </div>
        </dl>
        {!workspace && <p className="hint">Nothing is uploaded anywhere. Everything is read on this machine.</p>}
      </div>
    </div>
  );
}
