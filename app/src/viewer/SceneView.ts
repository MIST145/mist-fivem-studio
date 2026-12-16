// The 3D view: a lit, orbitable stage that holds one model, its materials and
// optionally a clip played on a stick figure. Three.js only; the data comes
// from the engine and nothing here invents geometry.
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import type { DecodedMesh, DecodedPose, DecodedTexture } from "../decode";

const GAME_UP = new THREE.Euler(-Math.PI / 2, 0, 0);

export class SceneView {
  readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera: THREE.PerspectiveCamera;
  private readonly controls: OrbitControls;
  private readonly stage = new THREE.Group();
  private readonly grid: THREE.GridHelper;
  private model: THREE.Group | null = null;
  private lines: THREE.LineSegments | null = null;
  private pose: DecodedPose | null = null;
  private frameIndex = 0;
  private playing = false;
  private wireframe = false;
  private disposed = false;
  private readonly clock = new THREE.Clock();
  private animation = 0;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    options: { preserveDrawingBuffer?: boolean } = {},
  ) {
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      alpha: false,
      preserveDrawingBuffer: options.preserveDrawingBuffer === true,
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;

    this.scene.background = new THREE.Color("#0b0e12");
    this.scene.fog = new THREE.Fog("#0b0e12", 40, 220);

    this.camera = new THREE.PerspectiveCamera(45, 1, 0.05, 4000);
    this.camera.position.set(4, 3, 6);
    this.camera.up.set(0, 1, 0);

    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.screenSpacePanning = true;
    this.controls.maxPolarAngle = Math.PI * 0.98;

    const hemi = new THREE.HemisphereLight("#c9d8ff", "#1a1d24", 1.15);
    const key = new THREE.DirectionalLight("#ffffff", 2.1);
    key.position.set(6, 10, 8);
    const rim = new THREE.DirectionalLight("#8fb6ff", 0.9);
    rim.position.set(-8, 4, -6);
    this.scene.add(hemi, key, rim);

    this.grid = new THREE.GridHelper(20, 20, "#2b3442", "#1b212b");
    this.grid.position.y = -0.001;
    this.scene.add(this.grid);
    this.scene.add(this.stage);
    this.stage.rotation.copy(GAME_UP);

    this.resize();
    this.renderer.setAnimationLoop(() => this.tick());
  }

  /** Replaces what the stage holds with `mesh`, textured by `texture`. */
  setModel(mesh: DecodedMesh, textures: (DecodedTexture | null)[] | DecodedTexture | null): void {
    this.clearModel();
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.BufferAttribute(mesh.positions, 3));
    if (mesh.normals.length === mesh.positions.length) {
      geometry.setAttribute("normal", new THREE.BufferAttribute(mesh.normals, 3));
    }
    if (mesh.uvs.length / 2 === mesh.positions.length / 3) {
      geometry.setAttribute("uv", new THREE.BufferAttribute(mesh.uvs, 2));
    }
    geometry.setIndex(new THREE.BufferAttribute(mesh.indices, 1));
    if (!geometry.getAttribute("normal")) geometry.computeVertexNormals();

    // One texture per material: a model whose materials draw different textures
    // must not have one painted over all of them.
    const byMaterial = Array.isArray(textures) ? textures : [textures];
    const materialAt = (index: number) => {
      const texture = byMaterial[index] ?? byMaterial[0] ?? null;
      const map = texture ? this.textureOf(texture) : null;
      return new THREE.MeshStandardMaterial({
        color: map ? "#ffffff" : "#aab4c2",
        map,
        metalness: 0.08,
        roughness: 0.72,
        side: THREE.DoubleSide,
        wireframe: this.wireframe,
      });
    };
    const group = new THREE.Group();
    const base = materialAt(0);
    if (mesh.submeshes.length > 0) {
      for (const sub of mesh.submeshes) {
        if (sub.indexCount === 0) continue;
        geometry.addGroup(sub.indexStart, sub.indexCount, sub.material);
      }
      const count = Math.max(...mesh.submeshes.map((s) => s.material)) + 1;
      const materials = Array.from({ length: count }, (_, i) => (i === 0 ? base : materialAt(i)));
      group.add(new THREE.Mesh(geometry, materials));
    } else {
      group.add(new THREE.Mesh(geometry, base));
    }
    this.model = group;
    this.stage.add(group);
    this.frameOn(mesh.bounds);
  }

  private textureOf(texture: DecodedTexture): THREE.DataTexture {
    const data = new Uint8Array(texture.rgba.length);
    data.set(texture.rgba);
    const map = new THREE.DataTexture(data, texture.width, texture.height, THREE.RGBAFormat);
    map.colorSpace = THREE.SRGBColorSpace;
    map.flipY = true;
    map.wrapS = THREE.RepeatWrapping;
    map.wrapT = THREE.RepeatWrapping;
    map.magFilter = THREE.LinearFilter;
    map.minFilter = THREE.LinearMipmapLinearFilter;
    map.generateMipmaps = true;
    map.anisotropy = this.renderer.capabilities.getMaxAnisotropy();
    map.needsUpdate = true;
    return map;
  }

  setTexture(texture: DecodedTexture | null): void {
    if (!this.model) return;
    const map = texture ? this.textureOf(texture) : null;
    this.model.traverse((object) => {
      if (!(object instanceof THREE.Mesh)) return;
      const materials = Array.isArray(object.material) ? object.material : [object.material];
      for (const material of materials) {
        if (material instanceof THREE.MeshStandardMaterial) {
          material.map = map;
          material.color.set(map ? "#ffffff" : "#aab4c2");
          material.needsUpdate = true;
        }
      }
    });
  }

  setWireframe(on: boolean): void {
    this.wireframe = on;
    this.model?.traverse((object) => {
      if (!(object instanceof THREE.Mesh)) return;
      const materials = Array.isArray(object.material) ? object.material : [object.material];
      for (const material of materials) {
        if (material instanceof THREE.MeshStandardMaterial) material.wireframe = on;
      }
    });
  }

  /**
   * Puts the camera where a product photo would be: fitted to the model's own
   * bounds, from three-quarters, so every prop fills the frame the same way.
   */
  frameModel(): void {
    const box = new THREE.Box3().setFromObject(this.stage);
    if (box.isEmpty()) return;
    const size = box.getSize(new THREE.Vector3());
    const centre = box.getCenter(new THREE.Vector3());
    const radius = Math.max(size.length() / 2, 0.001);
    const distance = (radius / Math.sin((this.camera.fov * Math.PI) / 360)) * 1.18;
    const direction = new THREE.Vector3(0.72, 0.5, 1).normalize();
    this.camera.position.copy(centre).addScaledVector(direction, distance);
    this.camera.near = Math.max(distance / 2000, 0.01);
    this.camera.far = distance * 8;
    this.camera.updateProjectionMatrix();
    this.controls.target.copy(centre);
    this.controls.update();
  }

  /** Draws one frame now, for a capture that cannot wait for the next tick. */
  renderNow(): void {
    this.controls.update();
    this.renderer.render(this.scene, this.camera);
  }

  setGrid(on: boolean): void {
    this.grid.visible = on;
  }

  /** Plays `pose` on a stick figure: joints as points, bones as lines. */
  setPose(pose: DecodedPose | null): void {
    this.clearPose();
    if (!pose || pose.kind !== "pose" || pose.frames === 0) return;
    this.pose = pose;
    this.frameIndex = 0;
    const positions = new Float32Array(pose.lines.length * 2 * 3);
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    const material = new THREE.LineBasicMaterial({ color: "#7cc4ff" });
    this.lines = new THREE.LineSegments(geometry, material);
    this.stage.add(this.lines);
    this.writeFrame(0);
    this.playing = true;
    this.fitPose();
  }

  private writeFrame(index: number): void {
    const pose = this.pose;
    const lines = this.lines;
    if (!pose || !lines) return;
    const attribute = lines.geometry.getAttribute("position") as THREE.BufferAttribute;
    const base = index * pose.joints * 3;
    pose.lines.forEach(([from, to], i) => {
      attribute.setXYZ(i * 2, pose.positions[base + from * 3], pose.positions[base + from * 3 + 1], pose.positions[base + from * 3 + 2]);
      attribute.setXYZ(i * 2 + 1, pose.positions[base + to * 3], pose.positions[base + to * 3 + 1], pose.positions[base + to * 3 + 2]);
    });
    attribute.needsUpdate = true;
    lines.geometry.computeBoundingSphere();
  }

  play(): void {
    this.playing = true;
  }

  pause(): void {
    this.playing = false;
  }

  get isPlaying(): boolean {
    return this.playing;
  }

  get poseFrames(): number {
    return this.pose?.frames ?? 0;
  }

  setFrame(index: number): void {
    if (!this.pose) return;
    this.frameIndex = Math.max(0, Math.min(this.pose.frames - 1, Math.round(index)));
    this.writeFrame(this.frameIndex);
  }

  get frame(): number {
    return this.frameIndex;
  }

  private fitPose(): void {
    const pose = this.pose;
    if (!pose || pose.frames === 0) return;
    const box = new THREE.Box3();
    const point = new THREE.Vector3();
    for (let f = 0; f < pose.frames; f += Math.max(1, Math.floor(pose.frames / 8))) {
      for (let j = 0; j < pose.joints; j++) {
        const at = (f * pose.joints + j) * 3;
        point.set(pose.positions[at], pose.positions[at + 1], pose.positions[at + 2]);
        box.expandByPoint(point);
      }
    }
    if (!box.isEmpty()) this.frameBox(box);
  }

  private frameOn(bounds: DecodedMesh["bounds"]): void {
    if (!bounds) return;
    const box = new THREE.Box3(
      new THREE.Vector3(bounds.min[0], bounds.min[1], bounds.min[2]),
      new THREE.Vector3(bounds.max[0], bounds.max[1], bounds.max[2]),
    );
    this.frameBox(box);
  }

  private frameBox(box: THREE.Box3): void {
    const center = box.getCenter(new THREE.Vector3());
    const size = box.getSize(new THREE.Vector3());
    // The stage is turned from the game's Z-up into Y-up.
    const worldCenter = center.clone().applyEuler(GAME_UP);
    const radius = Math.max(size.length() * 0.5, 0.35);
    const distance = radius / Math.sin((this.camera.fov * Math.PI) / 360) * 1.25;
    const direction = new THREE.Vector3(0.75, 0.55, 0.9).normalize();
    this.camera.position.copy(worldCenter).addScaledVector(direction, distance);
    this.camera.near = Math.max(distance / 5000, 0.02);
    this.camera.far = distance * 40;
    this.camera.updateProjectionMatrix();
    this.controls.target.copy(worldCenter);
    this.controls.update();
    this.grid.position.y = box.min.y - 0.001;
    this.grid.scale.setScalar(Math.max(1, radius / 6));
  }

  private clearModel(): void {
    if (!this.model) return;
    this.stage.remove(this.model);
    this.model.traverse((object) => {
      if (!(object instanceof THREE.Mesh)) return;
      object.geometry.dispose();
      const materials = Array.isArray(object.material) ? object.material : [object.material];
      for (const material of materials) {
        if (material instanceof THREE.MeshStandardMaterial) material.map?.dispose();
        material.dispose();
      }
    });
    this.model = null;
  }

  private clearPose(): void {
    if (!this.lines) return;
    this.stage.remove(this.lines);
    this.lines.geometry.dispose();
    (this.lines.material as THREE.Material).dispose();
    this.lines = null;
    this.pose = null;
  }

  clear(): void {
    this.clearModel();
    this.clearPose();
  }

  private tick(): void {
    if (this.disposed) return;
    const delta = this.clock.getDelta();
    if (this.playing && this.pose && this.pose.frames > 0) {
      this.animation += delta;
      const fps = Math.max(1, (this.pose.frames - 1) / Math.max(this.pose.seconds, 0.001));
      const next = Math.floor(this.animation * fps) % this.pose.frames;
      if (next !== this.frameIndex) {
        this.frameIndex = next;
        this.writeFrame(next);
      }
    }
    this.controls.update();
    this.renderer.render(this.scene, this.camera);
  }

  resize(): void {
    const width = this.canvas.clientWidth || 1;
    const height = this.canvas.clientHeight || 1;
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
  }

  dispose(): void {
    this.disposed = true;
    this.renderer.setAnimationLoop(null);
    this.clear();
    this.controls.dispose();
    this.renderer.dispose();
  }
}
