//! glTF 2.0 (binary, `.glb`) export of a decoded mesh, with its textures
//! embedded as PNG images. The game's Z-up space is turned into glTF's Y-up
//! (`x, y, z` becomes `x, z, -y`), so a model stands up in any glTF viewer.

use crate::geometry::Mesh;
use crate::pixels::{self, Image};
use serde_json::{json, Value};

/// One texture that a material may use.
#[derive(Debug, Clone)]
pub struct GltfTexture {
    pub name: String,
    pub image: Image,
}

/// What an export produced.
#[derive(Debug, Clone)]
pub struct Export {
    pub glb: Vec<u8>,
    pub triangles: usize,
    pub vertices: usize,
    pub materials: usize,
    pub textures: usize,
}

struct Buffer {
    bytes: Vec<u8>,
    views: Vec<Value>,
}

impl Buffer {
    fn new() -> Self {
        Self { bytes: Vec::new(), views: Vec::new() }
    }

    /// Appends `data` (padded to four bytes) and returns its buffer view index.
    fn view(&mut self, data: &[u8], target: Option<u32>) -> usize {
        while self.bytes.len() % 4 != 0 {
            self.bytes.push(0);
        }
        let offset = self.bytes.len();
        self.bytes.extend_from_slice(data);
        let mut view = json!({ "buffer": 0, "byteOffset": offset, "byteLength": data.len() });
        if let Some(t) = target {
            view["target"] = json!(t);
        }
        self.views.push(view);
        self.views.len() - 1
    }
}

/// Builds a `.glb` of `mesh`. `textures[i]` is used by material `i` when it
/// exists; materials without one draw in a neutral grey.
pub fn glb(mesh: &Mesh, name: &str, textures: &[GltfTexture]) -> Export {
    let mut buf = Buffer::new();
    let count = mesh.vertices();

    // Y-up positions.
    let mut positions = Vec::with_capacity(mesh.positions.len() * 4);
    let (mut lo, mut hi) = ([f32::MAX; 3], [f32::MIN; 3]);
    for v in mesh.positions.as_chunks::<3>().0 {
        let p = [v[0], v[2], -v[1]];
        for k in 0..3 {
            lo[k] = lo[k].min(p[k]);
            hi[k] = hi[k].max(p[k]);
            positions.extend_from_slice(&p[k].to_le_bytes());
        }
    }
    if count == 0 {
        lo = [0.0; 3];
        hi = [0.0; 3];
    }
    let mut accessors: Vec<Value> = Vec::new();
    let mut primitives: Vec<Value> = Vec::new();
    let mut attributes = json!({});
    if count > 0 {
        let view = buf.view(&positions, Some(34962));
        accessors.push(json!({
            "bufferView": view, "componentType": 5126, "count": count, "type": "VEC3",
            "min": lo, "max": hi,
        }));
        attributes["POSITION"] = json!(accessors.len() - 1);
        if mesh.layout.has_normals() && mesh.normals.len() == mesh.positions.len() {
            let mut bytes = Vec::with_capacity(mesh.normals.len() * 4);
            for v in mesh.normals.as_chunks::<3>().0 {
                for k in 0..3 {
                    bytes.extend_from_slice(&[v[0], v[2], -v[1]][k].to_le_bytes());
                }
            }
            let view = buf.view(&bytes, Some(34962));
            accessors.push(json!({ "bufferView": view, "componentType": 5126, "count": count, "type": "VEC3" }));
            attributes["NORMAL"] = json!(accessors.len() - 1);
        }
        if mesh.layout.has_uvs() && mesh.uvs.len() == count * 2 {
            let mut bytes = Vec::with_capacity(mesh.uvs.len() * 4);
            for v in mesh.uvs.as_chunks::<2>().0 {
                // glTF's V axis points down; GTA's points up.
                bytes.extend_from_slice(&v[0].to_le_bytes());
                bytes.extend_from_slice(&(1.0 - v[1]).to_le_bytes());
            }
            let view = buf.view(&bytes, Some(34962));
            accessors.push(json!({ "bufferView": view, "componentType": 5126, "count": count, "type": "VEC2" }));
            attributes["TEXCOORD_0"] = json!(accessors.len() - 1);
        }
    }

    // One primitive per submesh, each with its material.
    let materials_used = mesh.submeshes.iter().map(|s| s.material).max().map_or(0, |m| m + 1);
    if mesh.submeshes.is_empty() && count > 0 {
        primitives.push(json!({ "attributes": attributes, "mode": 4 }));
    }
    for sub in &mesh.submeshes {
        if sub.index_count == 0 {
            continue;
        }
        let start = sub.index_start as usize;
        let end = (start + sub.index_count as usize).min(mesh.indices.len());
        let slice = &mesh.indices[start..end];
        let mut bytes = Vec::with_capacity(slice.len() * 4);
        for i in slice {
            bytes.extend_from_slice(&i.to_le_bytes());
        }
        let view = buf.view(&bytes, Some(34963));
        accessors.push(json!({
            "bufferView": view, "componentType": 5125, "count": slice.len(), "type": "SCALAR",
        }));
        primitives.push(json!({
            "attributes": attributes,
            "indices": accessors.len() - 1,
            "material": sub.material,
            "mode": 4,
        }));
    }

    // Textures: every image embedded, one material per shader index.
    let mut images = Vec::new();
    let mut gltf_textures = Vec::new();
    let mut materials = Vec::new();
    let mut pngs: Vec<(usize, Vec<u8>)> = Vec::new();
    for (i, t) in textures.iter().enumerate() {
        if t.image.width == 0 || t.image.height == 0 {
            continue;
        }
        pngs.push((i, pixels::png(&t.image)));
    }
    for (slot, (i, bytes)) in pngs.iter().enumerate() {
        let view = buf.view(bytes, None);
        images.push(json!({ "bufferView": view, "mimeType": "image/png", "name": textures[*i].name }));
        gltf_textures.push(json!({ "sampler": 0, "source": slot, "name": textures[*i].name }));
    }
    // A material takes the texture with its own index; a material with none
    // takes the first, so a model with more shaders than textures is still
    // drawn with its own art instead of grey.
    let has = |m: u32| {
        pngs.iter()
            .position(|(i, _)| *i as u32 == m)
            .or_else(|| if pngs.is_empty() { None } else { Some(0) })
    };
    for m in 0..materials_used {
        let mut material = json!({
            "name": format!("material {m}"),
            "pbrMetallicRoughness": { "baseColorFactor": [0.72, 0.73, 0.76, 1.0], "metallicFactor": 0.0, "roughnessFactor": 0.85 },
            "doubleSided": true,
        });
        if let Some(t) = has(m) {
            material["pbrMetallicRoughness"]["baseColorFactor"] = json!([1.0, 1.0, 1.0, 1.0]);
            material["pbrMetallicRoughness"]["baseColorTexture"] = json!({ "index": t });
        }
        materials.push(material);
    }
    if materials.is_empty() {
        materials.push(json!({
            "name": "material 0",
            "pbrMetallicRoughness": { "baseColorFactor": [0.72, 0.73, 0.76, 1.0], "metallicFactor": 0.0, "roughnessFactor": 0.85 },
            "doubleSided": true,
        }));
    }

    let mut root = json!({
        "asset": { "version": "2.0", "generator": "MIST FiveM Studio" },
        "scene": 0,
        "scenes": [{ "nodes": [0], "name": name }],
        "nodes": [{ "mesh": 0, "name": name }],
        "meshes": [{ "name": name, "primitives": primitives }],
        "accessors": accessors,
        "bufferViews": buf.views,
        "buffers": [{ "byteLength": buf.bytes.len() }],
        "materials": materials,
    });
    if !gltf_textures.is_empty() {
        root["images"] = json!(images);
        root["textures"] = json!(gltf_textures);
        root["samplers"] = json!([{ "magFilter": 9729, "minFilter": 9987, "wrapS": 10497, "wrapT": 10497 }]);
    }

    let json_bytes = serde_json::to_vec(&root).unwrap_or_default();
    let mut json_padded = json_bytes.clone();
    while json_padded.len() % 4 != 0 {
        json_padded.push(b' ');
    }
    let mut bin = buf.bytes.clone();
    while bin.len() % 4 != 0 {
        bin.push(0);
    }
    let total = 12 + 8 + json_padded.len() + 8 + bin.len();
    let mut out = Vec::with_capacity(total);
    out.extend_from_slice(b"glTF");
    out.extend_from_slice(&2u32.to_le_bytes());
    out.extend_from_slice(&(total as u32).to_le_bytes());
    out.extend_from_slice(&(json_padded.len() as u32).to_le_bytes());
    out.extend_from_slice(b"JSON");
    out.extend_from_slice(&json_padded);
    out.extend_from_slice(&(bin.len() as u32).to_le_bytes());
    out.extend_from_slice(b"BIN\0");
    out.extend_from_slice(&bin);
    Export {
        glb: out,
        triangles: mesh.triangles(),
        vertices: count,
        materials: materials.len(),
        textures: gltf_textures.len(),
    }
}
