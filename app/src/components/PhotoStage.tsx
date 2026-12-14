// Photo mode: the same viewer, with no chrome, driven by the main process.
// The main process sends a prop, this draws it framed like a product shot and
// says when the frame is ready to capture. Nothing here decides what to show.
import { useEffect, useRef } from "react";
import type { PhotoTarget } from "../../shared/types";
import { api } from "../api";
import { decodeMesh, decodeTexture } from "../decode";
import { SceneView } from "../viewer/SceneView";

export function PhotoStage() {
  const canvas = useRef<HTMLCanvasElement | null>(null);
  const view = useRef<SceneView | null>(null);

  useEffect(() => {
    if (!canvas.current) return;
    const scene = new SceneView(canvas.current, { preserveDrawingBuffer: true });
    scene.setGrid(false);
    view.current = scene;
    // The first paint can happen before the canvas has a size, so the stage is
    // resized as soon as it does.
    const observer = new ResizeObserver(() => scene.resize());
    observer.observe(canvas.current);

    const off = api.onPhotoLoad((target: PhotoTarget) => {
      void (async () => {
        try {
          const mesh = decodeMesh(await api.assetMesh(target.path, target.drawable, target.lod));
          const resolved = await api.texturesFor(target.path);
          let texture = null;
          if (resolved.path) {
            const payload = await api.assetTexture(
              resolved.path,
              resolved.textureIndex,
              resolved.source === "embedded" ? target.drawable : undefined,
            );
            texture = decodeTexture(payload);
          }
          scene.setModel(mesh, texture);
          scene.resize();
          scene.frameModel();
          // Two frames: the first uploads the texture, the second is the one
          // that is captured, so a photo never shows a half-drawn model.
          scene.renderNow();
          requestAnimationFrame(() => {
            // The canvas reads its own pixels back: a hidden window's composited
            // layers are not what `capturePage` sees.
            scene.renderNow();
            api.photoFrame(canvas.current!.toDataURL("image/png"));
          });
        } catch (error) {
          api.photoFailed(error instanceof Error ? error.message : String(error));
        }
      })();
    });

    return () => {
      off();
      observer.disconnect();
      scene.dispose();
      view.current = null;
    };
  }, []);

  return (
    <div className="photo-stage">
      <canvas ref={canvas} className="photo-canvas" />
    </div>
  );
}
