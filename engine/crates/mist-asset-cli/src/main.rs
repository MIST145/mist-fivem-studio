//! The asset engine's front end: one JSON request per line on stdin, one JSON
//! answer per line on stdout. The desktop app spawns this binary and keeps it
//! open, so a 40 MB texture dictionary is inflated once per request, not once
//! per click, and no parse ever runs on the UI thread.
//!
//! Request:  {"id": 1, "op": "info", "path": "...", "drawable": 0, "lod": 0}
//! Answer:   {"id": 1, "ok": true, "result": {...}}
//!           {"id": 1, "ok": false, "error": "why"}

use mist_asset_core::geometry::{self, Mesh};
use mist_asset_core::pixels::{self, Image};
use mist_asset_core::{anim, drawable, gltf, open, ycd, ytd, AssetType, Kind, Resource};
use serde_json::{json, Map, Value};
use std::io::{BufRead, Write};
use std::path::{Path, PathBuf};

/// The largest side a texture is decoded at. A 4K map is 64 MB as RGBA8 and the
/// viewer can hold it; anything above this is a mip the file rarely has anyway.
const MAX_SIDE: u16 = 4096;
const MAX_TEXTURES: usize = 16;
const POSE_FPS: f32 = 30.0;
const MAX_POSE_FRAMES: usize = 600;

fn base64(bytes: &[u8]) -> String {
    const ABC: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::with_capacity(bytes.len().div_ceil(3) * 4);
    for c in bytes.chunks(3) {
        let n = (u32::from(c[0]) << 16) | (u32::from(*c.get(1).unwrap_or(&0)) << 8) | u32::from(*c.get(2).unwrap_or(&0));
        for (i, shift) in [18, 12, 6, 0].into_iter().enumerate() {
            out.push(if i <= c.len() { char::from(ABC[(n >> shift) as usize & 63]) } else { '=' });
        }
    }
    out
}

fn arg(req: &Map<String, Value>, key: &str) -> Option<usize> {
    req.get(key).and_then(Value::as_u64).map(|n| n as usize)
}

fn path_of(req: &Map<String, Value>) -> Result<PathBuf, String> {
    let path = req.get("path").and_then(Value::as_str).ok_or("`path` is required")?;
    Ok(PathBuf::from(path))
}

fn open_file(req: &Map<String, Value>) -> Result<(PathBuf, AssetType, Resource), String> {
    let path = path_of(req)?;
    let ty = AssetType::from_path(&path).ok_or("not a stream file this engine reads")?;
    let bytes = std::fs::read(&path).map_err(|e| format!("{}: {e}", path.display()))?;
    match open(&bytes, ty) {
        Ok(r) => Ok((path, ty, r)),
        Err(skip) => Err(skip.to_string()),
    }
}

fn texture_json(t: &ytd::Texture) -> Value {
    json!({
        "name": t.name,
        "width": t.width,
        "height": t.height,
        "format": t.format.name(),
        "levels": t.levels,
        "bytes": t.bytes(),
        "decodable": pixels::stored_bytes(&t.format.name(), u32::from(t.width.max(1)), u32::from(t.height.max(1))).is_some(),
    })
}

fn drawables_json(r: &Resource, ty: AssetType) -> Vec<Value> {
    geometry::drawable_points(r, ty)
        .iter()
        .filter_map(|at| {
            let d = drawable::drawable_at(r, *at)?;
            let lods: Vec<Value> = d
                .lods
                .iter()
                .map(|l| {
                    l.as_ref()
                        .map(|l| json!({ "models": l.models, "geometries": l.geometries, "vertices": l.vertices, "triangles": l.triangles }))
                        .unwrap_or(Value::Null)
                })
                .collect();
            let (lo, hi) = geometry::bounds_at(r, *at).unwrap_or(([0.0; 3], [0.0; 3]));
            Some(json!({
                "name": d.name,
                "lods": lods,
                "bounds": { "min": lo, "max": hi },
                "shaders": d.shaders,
                "shaderInfo": d
                    .shader_info
                    .iter()
                    .map(|s| json!({ "name": s.name, "textures": s.textures, "names": s.names }))
                    .collect::<Vec<_>>(),
                "textures": d.textures.iter().map(texture_json).collect::<Vec<_>>(),
            }))
        })
        .collect()
}

fn archetype_json(a: &mist_asset_core::ytyp::Archetype) -> Value {
    json!({
        "name": a.name,
        "textureDictionary": a.texture_dictionary,
        "clipDictionary": a.clip_dictionary,
        "drawableDictionary": a.drawable_dictionary,
        "physicsDictionary": a.physics_dictionary,
        "assetName": a.asset_name,
        "assetType": a.asset_type,
        "flags": a.flags,
        "lodDistance": a.lod_distance,
        "bounds": a.bounds.map(|(lo, hi)| json!({ "min": lo, "max": hi })),
    })
}

fn info(req: &Map<String, Value>) -> Result<Value, String> {
    let path = path_of(req)?;
    let ty = AssetType::from_path(&path).ok_or("not a stream file this engine reads")?;
    let bytes = std::fs::read(&path).map_err(|e| format!("{}: {e}", path.display()))?;
    // A map types file comes as the XML meta FiveM loads or as a binary
    // resource, so it is read before the resource check.
    if ty == AssetType::Ytyp {
        return Ok(match mist_asset_core::ytyp::read(&bytes) {
            Some(types) => json!({
                "kind": "archetypes",
                "fileBytes": bytes.len(),
                "format": if mist_asset_core::ytyp::is_xml(&bytes) { "xml" } else { "binary" },
                "types": types.name,
                "archetypes": types.archetypes.iter().map(archetype_json).collect::<Vec<_>>(),
            }),
            None => json!({ "kind": "unreadable", "reason": "not a map types file this engine reads" }),
        });
    }
    let kind = match mist_asset_core::classify(&bytes) {
        Kind::Escrow => json!({ "kind": "escrow", "reason": "encrypted with FiveM Asset Escrow" }),
        Kind::Empty => json!({ "kind": "empty" }),
        Kind::Xml => json!({ "kind": "xml" }),
        Kind::Unknown(h) => json!({ "kind": "unknown", "reason": format!("starts with {h:02x?}") }),
        Kind::Resource(h) => match open(&bytes, ty) {
            Err(skip) => json!({ "kind": "unreadable", "reason": skip.to_string() }),
            Ok(r) => {
                let size = bytes.len();
                match ty {
                    AssetType::Ytd => json!({
                        "kind": "textures",
                        "version": h.version,
                        "fileBytes": size,
                        "textures": ytd::textures(&r).unwrap_or_default().iter().map(texture_json).collect::<Vec<_>>(),
                    }),
                    AssetType::Ycd => {
                        let clips: Vec<Value> = ycd::clips(&r)
                            .unwrap_or_default()
                            .iter()
                            .map(|c| json!({
                                "name": c.name(),
                                "hash": c.hash,
                                "seconds": c.seconds(),
                                "parts": match &c.kind { ycd::ClipKind::List { parts, .. } => parts.len(), _ => 1 },
                            }))
                            .collect();
                        json!({ "kind": "clips", "version": h.version, "fileBytes": size, "clips": clips })
                    }
                    _ => json!({
                        "kind": "model",
                        "version": h.version,
                        "fileBytes": size,
                        "drawables": drawables_json(&r, ty),
                    }),
                }
            }
        },
    };
    Ok(kind)
}

fn mesh_json(m: &Mesh, name: Option<String>) -> Value {
    let positions: Vec<u8> = m.positions.iter().flat_map(|f| f.to_le_bytes()).collect();
    let normals: Vec<u8> = m.normals.iter().flat_map(|f| f.to_le_bytes()).collect();
    let uvs: Vec<u8> = m.uvs.iter().flat_map(|f| f.to_le_bytes()).collect();
    let indices: Vec<u8> = m.indices.iter().flat_map(|i| i.to_le_bytes()).collect();
    let bounds = geometry::mesh_bounds(m);
    json!({
        "name": name,
        "layout": m.layout.name(),
        "vertices": m.vertices(),
        "triangles": m.triangles(),
        "positions": base64(&positions),
        "normals": base64(&normals),
        "uvs": base64(&uvs),
        "indices": base64(&indices),
        "submeshes": m.submeshes.iter().map(|s| json!({
            "material": s.material, "indexStart": s.index_start, "indexCount": s.index_count, "vertices": s.vertices,
        })).collect::<Vec<_>>(),
        "skipped": m.skipped,
        "bounds": bounds.map(|(lo, hi)| json!({ "min": lo, "max": hi })),
    })
}

fn mesh(req: &Map<String, Value>) -> Result<Value, String> {
    let (_, ty, r) = open_file(req)?;
    let index = arg(req, "drawable").unwrap_or(0);
    let lod = arg(req, "lod").unwrap_or(0);
    let at = *geometry::drawable_points(&r, ty).get(index).ok_or("no such drawable")?;
    let m = geometry::mesh_at(&r, at, lod).ok_or("the model lists are not readable")?;
    let name = drawable::drawable_at(&r, at).and_then(|d| d.name);
    Ok(mesh_json(&m, name))
}

/// The mip level of `t` at most `MAX_SIDE` wide and high, decoded to RGBA8.
fn decode_texture(t: &ytd::Texture, r: &Resource) -> Result<(Image, u8), String> {
    let level = (0..t.levels.max(1))
        .find(|&l| (t.width >> l) <= MAX_SIDE && (t.height >> l) <= MAX_SIDE)
        .ok_or("no small enough mip level")?;
    let (w, h, data) = t.mip(r, level).ok_or("the pixels are not in the file")?;
    let img = pixels::decode(&t.format.name(), u32::from(w), u32::from(h), data).map_err(|e| e.to_string())?;
    Ok((img, level))
}

fn texture(req: &Map<String, Value>) -> Result<Value, String> {
    let (_, ty, r) = open_file(req)?;
    let list: Vec<ytd::Texture> = match arg(req, "drawable") {
        Some(i) => {
            let at = *geometry::drawable_points(&r, ty).get(i).ok_or("no such drawable")?;
            drawable::drawable_at(&r, at).map(|d| d.textures).unwrap_or_default()
        }
        None => ytd::textures(&r).unwrap_or_default(),
    };
    let t = list.get(arg(req, "texture").unwrap_or(0)).ok_or("no such texture")?;
    let (img, level) = decode_texture(t, &r)?;
    Ok(json!({
        "name": t.name,
        "width": img.width,
        "height": img.height,
        "format": t.format.name(),
        "level": level,
        "levels": t.levels,
        "rgba": base64(&img.rgba),
    }))
}

fn glb(req: &Map<String, Value>) -> Result<Value, String> {
    let (path, ty, r) = open_file(req)?;
    let index = arg(req, "drawable").unwrap_or(0);
    let lod = arg(req, "lod").unwrap_or(0);
    let out = req.get("out").and_then(Value::as_str).ok_or("`out` is required")?;
    let at = *geometry::drawable_points(&r, ty).get(index).ok_or("no such drawable")?;
    let d = drawable::drawable_at(&r, at).ok_or("the drawable is not readable")?;
    let m = geometry::mesh_at(&r, at, lod).ok_or("the model lists are not readable")?;
    if m.vertices() == 0 {
        return Err("this drawable has no triangles at that LOD".into());
    }
    let mut textures = Vec::new();
    let mut failed = Vec::new();
    for t in d.textures.iter().take(MAX_TEXTURES) {
        match decode_texture(t, &r) {
            Ok((img, _)) => textures.push(gltf::GltfTexture {
                name: t.name.clone().unwrap_or_else(|| format!("texture {}", textures.len())),
                image: img,
            }),
            Err(why) => failed.push(json!({ "name": t.name, "reason": why })),
        }
    }
    let name = d.name.clone().unwrap_or_else(|| {
        path.file_stem().map(|s| s.to_string_lossy().into_owned()).unwrap_or_else(|| "drawable".into())
    });
    let export = gltf::glb(&m, &name, &textures);
    std::fs::write(out, &export.glb).map_err(|e| format!("{out}: {e}"))?;
    Ok(json!({
        "path": out,
        "bytes": export.glb.len(),
        "triangles": export.triangles,
        "vertices": export.vertices,
        "materials": export.materials,
        "textures": export.textures,
        "skippedTextures": failed,
    }))
}

/// The body bones a stick figure draws and its lines.
fn figure(skeleton: &anim::Skeleton) -> (Vec<usize>, Vec<[usize; 2]>) {
    let drawn: Vec<usize> = (0..skeleton.bones.len()).filter(|&i| skeleton.bones[i].name.starts_with("SKEL_")).collect();
    let place = |i: usize| drawn.iter().position(|&d| d == i);
    let mut lines = Vec::new();
    for (n, &i) in drawn.iter().enumerate() {
        let mut p = skeleton.bones[i].parent;
        while let Ok(at) = usize::try_from(p) {
            if let Some(m) = place(at) {
                lines.push([m, n]);
                break;
            }
            p = skeleton.bones.get(at).map_or(-1, |b| b.parent);
        }
    }
    (drawn, lines)
}

fn pose(req: &Map<String, Value>) -> Result<Value, String> {
    let (_, _, r) = open_file(req)?;
    let clips = ycd::clips(&r).ok_or("the clip map is not readable")?;
    let c = clips.get(arg(req, "clip").unwrap_or(0)).ok_or("no such clip")?;
    let parts = match &c.kind {
        ycd::ClipKind::Single(p) => vec![p.clone()],
        ycd::ClipKind::List { parts, .. } => parts.clone(),
        ycd::ClipKind::Other(k) => return Err(format!("clip kind {k} is not known")),
    };
    let skeleton = anim::freemode(false);
    let (part, a, (matched, total)) = parts
        .iter()
        .filter_map(|p| {
            let a = anim::animation_at(&r, p.animation)?;
            let m = anim::matched(skeleton, &a);
            Some((p, a, m))
        })
        .max_by_key(|(_, _, m)| m.0)
        .ok_or("the animation is not readable")?;
    if total == 0 || matched * 2 < total {
        return Ok(json!({ "kind": "notPed", "matched": matched, "total": total }));
    }
    let span = (part.end - part.start).max(0.0);
    let seconds = part.seconds().max(0.0);
    let last = a.frames.saturating_sub(1);
    let count = ((seconds * POSE_FPS).ceil() as usize + 1).clamp(1, MAX_POSE_FRAMES);
    let (drawn, lines) = figure(skeleton);
    let mut positions = Vec::with_capacity(count * drawn.len() * 12);
    for i in 0..count {
        let t = part.start + if count > 1 { span * i as f32 / (count - 1) as f32 } else { 0.0 };
        let f = if a.seconds > 0.0 { ((t / a.seconds) * last as f32).round().clamp(0.0, last as f32) as usize } else { 0 };
        let values = a.values(f).ok_or("a frame is not readable")?;
        let world = anim::pose(skeleton, &a, &values);
        for &i in &drawn {
            positions.extend(world[i].iter().flat_map(|v| v.to_le_bytes()));
        }
    }
    Ok(json!({
        "kind": "pose",
        "seconds": seconds,
        "frames": count,
        "joints": drawn.len(),
        "lines": lines,
        "positions": base64(&positions),
        "matched": matched,
        "total": total,
        "skipped": a.skipped,
    }))
}

fn handle(req: &Map<String, Value>) -> Result<Value, String> {
    let op = req.get("op").and_then(Value::as_str).unwrap_or("ping");
    match op {
        "ping" => Ok(json!({ "engine": "mist-asset-engine", "version": env!("CARGO_PKG_VERSION"), "formats": ["ydr", "yft", "ydd", "ytd", "ycd"] })),
        "info" => info(req),
        "mesh" => mesh(req),
        "texture" => texture(req),
        "glb" => glb(req),
        "pose" => pose(req),
        other => Err(format!("unknown op `{other}`")),
    }
}

fn main() {
    let stdin = std::io::stdin();
    let mut out = std::io::BufWriter::new(std::io::stdout());
    for line in stdin.lock().lines() {
        let Ok(line) = line else { break };
        let line = line.trim();
        if line.is_empty() {
            continue;
        }
        let request: Value = match serde_json::from_str(line) {
            Ok(v) => v,
            Err(e) => {
                let _ = writeln!(out, "{}", json!({ "ok": false, "error": format!("bad request: {e}") }));
                let _ = out.flush();
                continue;
            }
        };
        let id = request.get("id").cloned().unwrap_or(Value::Null);
        let answer = match request.as_object() {
            Some(map) => match handle(map) {
                Ok(result) => json!({ "id": id, "ok": true, "result": result }),
                Err(error) => json!({ "id": id, "ok": false, "error": error }),
            },
            None => json!({ "id": id, "ok": false, "error": "request must be a JSON object" }),
        };
        let _ = writeln!(out, "{answer}");
        let _ = out.flush();
    }
}

#[allow(dead_code)]
fn unused(_: &Path) {}
