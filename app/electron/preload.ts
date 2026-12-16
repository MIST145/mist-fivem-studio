// The only door between the page and the machine: a fixed set of calls, each
// one answered by the main process after it checks the path it was given.
import { contextBridge, ipcRenderer } from "electron";
import type { MistApi } from "../shared/types";

const api: MistApi = {
  pickWorkspace: () => ipcRenderer.invoke("workspace:pick"),
  openWorkspace: (root) => ipcRenderer.invoke("workspace:open", root),
  currentWorkspace: () => ipcRenderer.invoke("workspace:current"),
  assetInfo: (filePath) => ipcRenderer.invoke("asset:info", filePath),
  assetMesh: (filePath, drawable, lod) => ipcRenderer.invoke("asset:mesh", filePath, drawable, lod),
  assetTexture: (filePath, index, drawable) => ipcRenderer.invoke("asset:texture", filePath, index, drawable),
  assetPose: (filePath, clip) => ipcRenderer.invoke("asset:pose", filePath, clip),
  exportGlb: (filePath, drawable, lod) => ipcRenderer.invoke("asset:glb", filePath, drawable, lod),
  audit: (root) => ipcRenderer.invoke("workspace:audit", root),
  archetypes: () => ipcRenderer.invoke("workspace:archetypes"),
  texturesFor: (filePath, drawable, materials) => ipcRenderer.invoke("asset:textures", filePath, drawable, materials),
  photos: (options) => ipcRenderer.invoke("photo:run", options),
  cancelPhotos: () => ipcRenderer.invoke("photo:cancel"),
  choosePhotoFolder: () => ipcRenderer.invoke("photo:folder"),
  onPhotoProgress: (handler) => {
    const listener = (_event: unknown, progress: Parameters<typeof handler>[0]) => handler(progress);
    ipcRenderer.on("photo:progress", listener);
    return () => {
      ipcRenderer.removeListener("photo:progress", listener);
    };
  },
  onPhotoLoad: (handler) => {
    const listener = (_event: unknown, target: Parameters<typeof handler>[0]) => handler(target);
    ipcRenderer.on("photo:load", listener);
    return () => {
      ipcRenderer.removeListener("photo:load", listener);
    };
  },
  photoFrame: (dataUrl) => ipcRenderer.send("photo:frame", dataUrl),
  photoFailed: (reason) => ipcRenderer.send("photo:failed", reason),
  engineStatus: () => ipcRenderer.invoke("engine:status"),
  openExternal: (url) => ipcRenderer.invoke("shell:open", url),
  revealInFolder: (filePath) => ipcRenderer.invoke("shell:reveal", filePath),
  startAsset: () => ipcRenderer.invoke("app:start-asset"),
  onMenu: (action, handler) => {
    const listener = () => handler();
    ipcRenderer.on(`menu:${action}`, listener);
    return () => {
      ipcRenderer.removeListener(`menu:${action}`, listener);
    };
  },
};

contextBridge.exposeInMainWorld("mist", api);
