import { useCallback, useEffect, useRef, useState } from "react";
import type { AssetFile, AssetInfo, DrawableInfo, ResolvedTexture, TextureInfo } from "../../shared/types";
import { api, reason } from "../api";
import { decodeMesh, decodePose, decodeTexture, formatBytes, formatCount, type DecodedMesh, type DecodedTexture, type DecodedPose } from "../decode";
import { SceneView } from "../viewer/SceneView";

interface Props {
  asset: AssetFile;
}

type Loaded =
  | { kind: "model"; info: Extract<AssetInfo, { kind: "model" }>; mesh: DecodedMesh }
  | { kind: "textures"; info: Extract<AssetInfo, { kind: "textures" }> }
  | { kind: "clips"; info: Extract<AssetInfo, { kind: "clips" }> }
  | { kind: "none"; info: AssetInfo };

export function AssetView({ asset }: Props) {
  const [state, setState] = useState<Loaded | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [drawable, setDrawable] = useState(0);
  const [lod, setLod] = useState(0);

  useEffect(() => {
    setDrawable(0);
    setLod(0);
  }, [asset.path]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    setState(null);
    (async () => {
      try {
        const info = await api.assetInfo(asset.path);
        if (cancelled) return;
        if (info.kind === "model") {
          const mesh = decodeMesh(await api.assetMesh(asset.path, drawable, lod));
          if (cancelled) return;
          setState({ kind: "model", info, mesh });
        } else if (info.kind === "textures") {
          setState({ kind: "textures", info });
        } else if (info.kind === "clips") {
          setState({ kind: "clips", info });
        } else {
          setState({ kind: "none", info });
        }
      } catch (failure) {
        if (!cancelled) setError(reason(failure));
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [asset.path, drawable, lod]);

  if (error) {
    return (
      <div className="panel-error">
        <h2>{asset.name}</h2>
        <p>{error}</p>
        <p className="hint">
          Encrypted (FiveM Asset Escrow) files are named, never read. Files that are not RSC7 resources cannot be
          opened.
        </p>
      </div>
    );
  }

  if (!state) {
    return <div className="panel-loading">{loading ? "Reading the file…" : "No data"}</div>;
  }

  if (state.kind === "model") {
    return (
      <ModelView
        asset={asset}
        info={state.info}
        mesh={state.mesh}
        drawable={drawable}
        lod={lod}
        onDrawable={setDrawable}
        onLod={setLod}
      />
    );
  }
  if (state.kind === "textures") {
    return <TextureView asset={asset} textures={state.info.textures} />;
  }
  if (state.kind === "clips") {
    return <ClipView asset={asset} clips={state.info.clips} />;
  }
  return (
    <div className="panel-error">
      <h2>{asset.name}</h2>
      <p>{describe(state.info)}</p>
    </div>
  );
}

function describe(info: AssetInfo): string {
  if (info.kind === "escrow") return "This file is encrypted with FiveM Asset Escrow, so its contents cannot be read.";
  if (info.kind === "xml") return "This is an XML export (CodeWalker / OpenFormats), not a game resource.";
  if (info.kind === "empty") return "This file is empty.";
  if (info.kind === "unreadable") return info.reason ?? "The file could not be read.";
  return "This file is not a RAGE resource.";
}

// ---- model -------------------------------------------------------------------

interface ModelProps {
  asset: AssetFile;
  info: Extract<AssetInfo, { kind: "model" }>;
  mesh: DecodedMesh;
  drawable: number;
  lod: number;
  onDrawable: (index: number) => void;
  onLod: (lod: number) => void;
}

function ModelView({ asset, info, mesh, drawable, lod, onDrawable, onLod }: ModelProps) {
  const canvas = useRef<HTMLCanvasElement | null>(null);
  const view = useRef<SceneView | null>(null);
  const [texture, setTexture] = useState<DecodedTexture | null>(null);
  const [textureIndex, setTextureIndex] = useState(0);
  const [wireframe, setWireframe] = useState(false);
  const [grid, setGrid] = useState(true);
  // Where the textures come from: the model itself, a `.ytd` beside it, or the
  // dictionary its archetype names. `dictionary` is the file actually read.
  const [resolved, setResolved] = useState<ResolvedTexture | null>(null);
  const [dictionary, setDictionary] = useState<string | null>(null);
  const [dictionaryTextures, setDictionaryTextures] = useState<TextureInfo[]>([]);

  const current: DrawableInfo | undefined = info.drawables[drawable];
  const embedded: TextureInfo[] = current?.textures ?? [];
  const external = dictionary !== null && dictionary !== asset.path;
  const textures: TextureInfo[] = external ? dictionaryTextures : embedded;

  useEffect(() => {
    if (!canvas.current) return;
    const scene = new SceneView(canvas.current);
    view.current = scene;
    const observer = new ResizeObserver(() => scene.resize());
    observer.observe(canvas.current);
    return () => {
      observer.disconnect();
      scene.dispose();
      view.current = null;
    };
  }, []);

  useEffect(() => {
    view.current?.setModel(mesh, texture);
  }, [mesh, texture]);

  useEffect(() => {
    view.current?.setWireframe(wireframe);
  }, [wireframe]);

  useEffect(() => {
    view.current?.setGrid(grid);
  }, [grid]);

  // Ask the main process which dictionary belongs to this model.
  useEffect(() => {
    let cancelled = false;
    setResolved(null);
    api
      .texturesFor(asset.path, drawable)
      .then((answer) => {
        if (cancelled) return;
        setResolved(answer);
        setDictionary(answer.path);
        setTextureIndex(answer.textureIndex);
      })
      .catch(() => {
        if (!cancelled) setResolved(null);
      });
    return () => {
      cancelled = true;
    };
  }, [asset.path, drawable]);

  // The textures inside whichever dictionary is selected.
  useEffect(() => {
    let cancelled = false;
    if (!dictionary || dictionary === asset.path) {
      setDictionaryTextures([]);
      return;
    }
    api
      .assetInfo(dictionary)
      .then((answer) => {
        if (!cancelled) setDictionaryTextures(answer.kind === "textures" ? answer.textures : []);
      })
      .catch(() => {
        if (!cancelled) setDictionaryTextures([]);
      });
    return () => {
      cancelled = true;
    };
  }, [dictionary, asset.path]);

  useEffect(() => {
    let cancelled = false;
    if (!dictionary || textures.length === 0) {
      setTexture(null);
      return;
    }
    const request =
      dictionary === asset.path
        ? api.assetTexture(asset.path, textureIndex, drawable)
        : api.assetTexture(dictionary, textureIndex);
    request
      .then((payload) => {
        if (!cancelled) setTexture(decodeTexture(payload));
      })
      .catch(() => {
        if (!cancelled) setTexture(null);
      });
    return () => {
      cancelled = true;
    };
  }, [asset.path, dictionary, drawable, textureIndex, textures.length]);

  const lods = current?.lods ?? [];
  return (
    <div className="viewer">
      <div className="viewer-toolbar">
        {info.drawables.length > 1 && (
          <label className="control">
            <span>Drawable</span>
            <select value={drawable} onChange={(event) => onDrawable(Number(event.target.value))}>
              {info.drawables.map((item, index) => (
                <option key={index} value={index}>
                  {item.name ?? `drawable ${index}`}
                </option>
              ))}
            </select>
          </label>
        )}
        <label className="control">
          <span>LOD</span>
          <select value={lod} onChange={(event) => onLod(Number(event.target.value))}>
            {lods.map((entry, index) => (
              <option key={index} value={index} disabled={!entry}>
                {["high", "medium", "low", "very low"][index]}
                {entry ? ` · ${formatCount(entry.triangles)} tris` : " · none"}
              </option>
            ))}
          </select>
        </label>
        {(embedded.length > 0 || (resolved?.candidates.length ?? 0) > 0) && (
          <label className="control">
            <span>Textures</span>
            <select
              value={dictionary ?? ""}
              onChange={(event) => {
                setDictionary(event.target.value || null);
                setTextureIndex(0);
              }}
            >
              <option value="">No texture</option>
              {embedded.length > 0 && (
                <option value={asset.path}>embedded · {embedded.length}</option>
              )}
              {(resolved?.candidates ?? []).map((candidate) => (
                <option key={candidate.path} value={candidate.path}>
                  {candidate.name} · {candidate.textures} · {candidate.source}
                </option>
              ))}
            </select>
          </label>
        )}
        {textures.length > 1 && (
          <label className="control">
            <span>Texture</span>
            <select value={textureIndex} onChange={(event) => setTextureIndex(Number(event.target.value))}>
              {textures.map((item, index) => (
                <option key={index} value={index}>
                  {item.name ?? `texture ${index}`} · {item.format}
                </option>
              ))}
            </select>
          </label>
        )}
        <label className="control control-check">
          <input type="checkbox" checked={wireframe} onChange={(event) => setWireframe(event.target.checked)} />
          <span>Wireframe</span>
        </label>
        <label className="control control-check">
          <input type="checkbox" checked={grid} onChange={(event) => setGrid(event.target.checked)} />
          <span>Grid</span>
        </label>
        <span className="toolbar-note">
          {resolved ? `${resolved.detail}. ` : ""}
          {(current?.shaders ?? 0) > 1 && (
            <span title="A model with several shaders reads several texture dictionaries; the studio binds one texture to all of them for now.">
              {current!.shaders} shaders ·{" "}
            </span>
          )}
          {formatCount(mesh.triangles)} triangles · {formatCount(mesh.vertices)} vertices · {mesh.layout.replaceAll("+", " + ")}
          {mesh.skipped > 0 ? ` · ${mesh.skipped} ${mesh.skipped === 1 ? "geometry" : "geometries"} not shown` : ""}
        </span>
      </div>
      <div className="canvas-wrap">
        <canvas ref={canvas} className="canvas" />
        {mesh.triangles === 0 && (
          <div className="canvas-note">This LOD has no triangles in the file. Try another LOD.</div>
        )}
      </div>
    </div>
  );
}

// ---- textures ----------------------------------------------------------------

function TextureView({ asset, textures }: { asset: AssetFile; textures: TextureInfo[] }) {
  const [index, setIndex] = useState(0);
  const [image, setImage] = useState<DecodedTexture | null>(null);
  const [error, setError] = useState<string | null>(null);
  const canvas = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    setIndex(0);
  }, [asset.path]);

  useEffect(() => {
    if (textures.length === 0) return;
    let cancelled = false;
    setError(null);
    api
      .assetTexture(asset.path, index)
      .then((payload) => {
        if (!cancelled) setImage(decodeTexture(payload));
      })
      .catch((failure) => {
        if (!cancelled) {
          setImage(null);
          setError(reason(failure));
        }
      });
    return () => {
      cancelled = true;
    };
  }, [asset.path, index, textures.length]);

  useEffect(() => {
    const element = canvas.current;
    if (!element || !image) return;
    element.width = image.width;
    element.height = image.height;
    const context = element.getContext("2d");
    if (!context) return;
    context.putImageData(new ImageData(image.rgba, image.width, image.height), 0, 0);
  }, [image]);

  if (textures.length === 0) {
    return <div className="panel-error"><h2>{asset.name}</h2><p>This dictionary holds no textures.</p></div>;
  }

  return (
    <div className="viewer">
      <div className="viewer-toolbar">
        <label className="control">
          <span>Texture</span>
          <select value={index} onChange={(event) => setIndex(Number(event.target.value))}>
            {textures.map((item, position) => (
              <option key={position} value={position}>
                {item.name ?? `texture ${position}`} · {item.format}
              </option>
            ))}
          </select>
        </label>
        <span className="toolbar-note">
          {image ? `${image.width} × ${image.height} · mip ${image.level} · ${image.format}` : ""}
        </span>
      </div>
      <div className="canvas-wrap canvas-wrap-texture">
        {error ? (
          <div className="canvas-note">{error}</div>
        ) : (
          <canvas ref={canvas} className="texture-canvas" />
        )}
      </div>
      <div className="texture-strip">
        {textures.slice(0, 64).map((item, position) => (
          <button
            key={position}
            className={`chip ${position === index ? "is-selected" : ""}`}
            onClick={() => setIndex(position)}
            title={`${item.name ?? "unnamed"} · ${item.width}×${item.height} · ${item.format}`}
          >
            {item.name ?? `texture ${position}`}
            <small>
              {item.width}×{item.height}
            </small>
          </button>
        ))}
      </div>
    </div>
  );
}

// ---- clips -------------------------------------------------------------------

function ClipView({ asset, clips }: { asset: AssetFile; clips: Extract<AssetInfo, { kind: "clips" }>["clips"] }) {
  const canvas = useRef<HTMLCanvasElement | null>(null);
  const view = useRef<SceneView | null>(null);
  const [index, setIndex] = useState(0);
  const [pose, setPose] = useState<DecodedPose | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [playing, setPlaying] = useState(true);
  const [frame, setFrame] = useState(0);

  useEffect(() => {
    if (!canvas.current) return;
    const scene = new SceneView(canvas.current);
    view.current = scene;
    const observer = new ResizeObserver(() => scene.resize());
    observer.observe(canvas.current);
    return () => {
      observer.disconnect();
      scene.dispose();
      view.current = null;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    setError(null);
    setPose(null);
    api
      .assetPose(asset.path, index)
      .then((payload) => {
        if (cancelled) return;
        const decoded = decodePose(payload);
        setPose(decoded);
        view.current?.setPose(decoded.kind === "pose" ? decoded : null);
      })
      .catch((failure) => {
        if (!cancelled) setError(reason(failure));
      });
    return () => {
      cancelled = true;
    };
  }, [asset.path, index]);

  useEffect(() => {
    const scene = view.current;
    if (!scene) return;
    if (playing) scene.play();
    else scene.pause();
  }, [playing, pose]);

  useEffect(() => {
    if (!playing || !pose || pose.kind !== "pose") return;
    const timer = setInterval(() => setFrame(view.current?.frame ?? 0), 100);
    return () => clearInterval(timer);
  }, [playing, pose]);

  if (clips.length === 0) {
    return <div className="panel-error"><h2>{asset.name}</h2><p>This dictionary holds no clips.</p></div>;
  }

  return (
    <div className="viewer">
      <div className="viewer-toolbar">
        <label className="control">
          <span>Clip</span>
          <select value={index} onChange={(event) => setIndex(Number(event.target.value))}>
            {clips.map((clip, position) => (
              <option key={position} value={position}>
                {clip.name ?? `clip ${position}`} · {(clip.seconds ?? 0).toFixed(2)} s
              </option>
            ))}
          </select>
        </label>
        <button className="button" onClick={() => setPlaying(!playing)} disabled={!pose || pose.kind !== "pose"}>
          {playing ? "Pause" : "Play"}
        </button>
        <span className="toolbar-note">
          {pose?.kind === "pose"
            ? `${pose.joints} bones · ${pose.frames} frames · ${pose.seconds.toFixed(2)} s · frame ${frame}`
            : pose
              ? "This clip's bones are not a ped's, so it has no stick figure."
              : ""}
        </span>
      </div>
      <div className="canvas-wrap">
        <canvas ref={canvas} className="canvas" />
        {error && <div className="canvas-note">{error}</div>}
        {pose?.kind === "pose" && (
          <div className="canvas-note canvas-note-bottom">
            Stick figure on the freemode ped skeleton: {pose.matched} of {pose.total} bones matched.
          </div>
        )}
      </div>
    </div>
  );
}

export function useAssetSummary(asset: AssetFile | null): string {
  const load = useCallback(async () => {
    if (!asset) return "";
    try {
      const info = await api.assetInfo(asset.path);
      return info.kind;
    } catch {
      return "";
    }
  }, [asset]);
  void load;
  return asset ? formatBytes(asset.bytes) : "";
}
