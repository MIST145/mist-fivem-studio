//! Geometry of a drawable: positions, normals, texture coordinates, triangle
//! lists and one submesh per geometry, plus where the drawables of a file are.
//!
//! The upstream reader (`drawable::mesh_at`) decodes positions and triangles and
//! proves them against the counts the file declares. This module adds the two
//! other vertex elements the renderer needs (normal, UV0) and the material of
//! every geometry. Nothing is assumed about the layout: the vertex declaration
//! (`vertex buffer + 0x30`: flags at `+0`, one 4-bit element type per nibble at
//! `+8`) is decoded with candidate type tables and a table is accepted only when
//! the sizes it gives add up to exactly the stride the file stores. A geometry
//! whose declaration cannot be confirmed is still returned, with positions and
//! triangles only, and says so in [`Mesh::layout`].

use crate::{drawable, AssetType, Resource, SYSTEM_BASE};

/// A 4-bit element type is only trusted when the sizes of every element add up
/// to the stride; the tables below are the readings that occur in RAGE files.
/// Index is the nibble value, the value is the element size in bytes.
const TABLE_FLOAT3_AT_6: [u8; 16] = [0, 4, 8, 4, 8, 16, 12, 4, 4, 2, 6, 16, 12, 0, 0, 0];
const TABLE_FLOAT3_AT_5: [u8; 16] = [0, 4, 8, 4, 8, 12, 16, 4, 4, 2, 6, 16, 12, 0, 0, 0];

/// One geometry's triangles, with the material (shader index) it draws with.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SubMesh {
    /// Index of the shader in the drawable's shader group, clamped to it.
    pub material: u32,
    /// First index in [`Mesh::indices`].
    pub index_start: u32,
    pub index_count: u32,
    pub vertices: u32,
}

/// How a mesh's vertex data was read.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub enum Layout {
    #[default]
    /// Position only: the declaration did not confirm against the stride.
    Positions,
    /// Position and UV0.
    PositionUv,
    /// Position and normal.
    PositionNormal,
    /// Position, normal and UV0.
    Full,
}

impl Layout {
    pub fn name(self) -> &'static str {
        match self {
            Self::Positions => "positions",
            Self::PositionUv => "position+uv",
            Self::PositionNormal => "position+normal",
            Self::Full => "position+normal+uv",
        }
    }

    pub fn has_normals(self) -> bool {
        matches!(self, Self::PositionNormal | Self::Full)
    }

    pub fn has_uvs(self) -> bool {
        matches!(self, Self::PositionUv | Self::Full)
    }
}

/// Every triangle of one LOD, all models and geometries joined.
#[derive(Debug, Clone, Default)]
pub struct Mesh {
    /// x, y, z per vertex, in the game's Z-up space.
    pub positions: Vec<f32>,
    /// x, y, z per vertex; empty unless [`Mesh::layout`] has normals.
    pub normals: Vec<f32>,
    /// u, v per vertex; empty unless [`Mesh::layout`] has UVs.
    pub uvs: Vec<f32>,
    /// Three per triangle, into `positions / 3`.
    pub indices: Vec<u32>,
    pub submeshes: Vec<SubMesh>,
    /// Geometries left out (not triangle lists, or their data is not there).
    pub skipped: u32,
    pub layout: Layout,
}

impl Mesh {
    pub fn triangles(&self) -> usize {
        self.indices.len() / 3
    }

    pub fn vertices(&self) -> usize {
        self.positions.len() / 3
    }
}

/// The element offsets and sizes the declaration gives, when they add up to the
/// stride.
fn layout_of(types: u64, stride: usize) -> Option<Vec<(usize, usize)>> {
    let nibbles: Vec<usize> = (0..16).map(|i| ((types >> (4 * i)) & 0xf) as usize).collect();
    for table in [&TABLE_FLOAT3_AT_6, &TABLE_FLOAT3_AT_5] {
        let sizes: Vec<usize> = nibbles.iter().map(|&n| usize::from(table[n])).collect();
        // Element 0 must be the position (three floats) and the elements must
        // fill the stride exactly, with nothing left over.
        if sizes.first() != Some(&12) || sizes.iter().sum::<usize>() != stride {
            continue;
        }
        let mut at = 0;
        return Some(sizes.into_iter().map(|s| {
            let here = at;
            at += s;
            (here, s)
        }).collect());
    }
    None
}

/// The drawables of a file and their places in the pages.
pub fn drawable_points(r: &Resource, ty: AssetType) -> Vec<u64> {
    match ty {
        AssetType::Ydr => vec![SYSTEM_BASE],
        AssetType::Yft => r.u64(SYSTEM_BASE + 0x30).map(|at| vec![at]).unwrap_or_default(),
        AssetType::Ydd => {
            let (Some(list), Some(n)) = (r.u64(SYSTEM_BASE + 0x30), r.u16(SYSTEM_BASE + 0x38)) else {
                return Vec::new();
            };
            (0..u64::from(n)).filter_map(|i| r.u64(list + i * 8)).collect()
        }
        _ => Vec::new(),
    }
}

/// The mesh of LOD `lod` of the drawable at `at`.
pub fn mesh_at(r: &Resource, at: u64, lod: usize) -> Option<Mesh> {
    let list_ptr = r.u64(at + 0x50 + 8 * lod.min(3) as u64)?;
    let shaders = match r.u64(at + 0x10) {
        Some(group) => u32::from(r.u16(group + 0x18).unwrap_or(0)),
        None => 0,
    };
    let mut out = Mesh { layout: Layout::Positions, ..Mesh::default() };
    if list_ptr == 0 {
        return Some(out);
    }
    let mut budget = r.system.len() + r.graphics.len();
    let mut any_uv = false;
    let mut any_normal = false;
    for model in list(r, list_ptr, &mut budget)? {
        for g in list(r, model + 0x08, &mut budget)? {
            match geometry(r, g, shaders, &mut out, &mut budget) {
                Some((normals, uvs)) => {
                    any_normal |= normals;
                    any_uv |= uvs;
                }
                None => out.skipped += 1,
            }
        }
    }
    out.layout = match (any_normal, any_uv) {
        (true, true) => Layout::Full,
        (true, false) => Layout::PositionNormal,
        (false, true) => Layout::PositionUv,
        (false, false) => Layout::Positions,
    };
    Some(out)
}

/// A pointer list (`+0` array, `+8` u16 count), charging the budget.
fn list(r: &Resource, at: u64, budget: &mut usize) -> Option<Vec<u64>> {
    let array = r.u64(at)?;
    let count = usize::from(r.u16(at + 8)?);
    if count > 4096 {
        return None;
    }
    *budget = budget.checked_sub(count * 8 + 0x10)?;
    (0..count as u64).map(|i| r.u64(array + i * 8)).collect()
}

/// One geometry: its triangles, and its vertex elements when the declaration
/// confirms them. Returns which of normals and UVs were appended.
fn geometry(r: &Resource, g: u64, shaders: u32, out: &mut Mesh, budget: &mut usize) -> Option<(bool, bool)> {
    if r.u16(g + 0x62)? != 3 {
        return None;
    }
    let vb = r.u64(g + 0x18)?;
    let stride = usize::from(r.u16(vb + 0x08)?);
    let count = r.u32(vb + 0x18)? as usize;
    let decl = r.u64(vb + 0x30)?;
    if r.u32(decl)? & 1 == 0 || stride < 12 || count == 0 {
        return None;
    }
    let data = r.bytes(r.u64(vb + 0x20)?, count.checked_mul(stride)?)?;
    let ib = r.u64(g + 0x38)?;
    let n = r.u32(ib + 0x08)? as usize;
    let idx = r.bytes(r.u64(ib + 0x10)?, n.checked_mul(2)?)?;
    *budget = budget.checked_sub(count * 12 + n * 2)?;
    let elements = layout_of(r.u64(decl + 8)?, stride);
    // The first element after the position that holds two floats is UV0; the
    // first that holds three is the normal.
    let uv_at = elements.as_ref().and_then(|e| e.iter().skip(1).find(|(_, s)| *s == 8).map(|(o, _)| *o));
    let normal_at = elements.as_ref().and_then(|e| e.iter().skip(1).find(|(_, s)| *s == 12).map(|(o, _)| *o));
    let base = u32::try_from(out.positions.len() / 3).ok()?;
    let mut indices = Vec::with_capacity(n - n % 3);
    for c in idx.as_chunks::<2>().0.iter().take(n - n % 3) {
        let i = u32::from(u16::from_le_bytes(*c));
        if i as usize >= count {
            return None;
        }
        indices.push(base + i);
    }
    for v in data.chunks_exact(stride) {
        let f = |at: usize| f32::from_le_bytes([v[at], v[at + 1], v[at + 2], v[at + 3]]);
        for k in 0..3 {
            out.positions.push(f(4 * k));
        }
        if let Some(at) = normal_at {
            for k in 0..3 {
                out.normals.push(f(at + 4 * k));
            }
        }
        if let Some(at) = uv_at {
            out.uvs.push(f(at));
            out.uvs.push(f(at + 4));
        }
    }
    let index_start = u32::try_from(out.indices.len()).ok()?;
    out.indices.extend(indices.iter().copied());
    // The shader a geometry draws with, when the drawable lists any.
    let material = match shaders {
        0 => 0,
        n => r.u32(g + 0x10).map_or(0, |s| s.min(n - 1)),
    };
    out.submeshes.push(SubMesh {
        material,
        index_start,
        index_count: u32::try_from(indices.len()).ok()?,
        vertices: u32::try_from(count).ok()?,
    });
    Some((normal_at.is_some(), uv_at.is_some()))
}

/// The box the file stores for the drawable at `at`.
pub fn bounds_at(r: &Resource, at: u64) -> Option<([f32; 3], [f32; 3])> {
    let v = |p: u64| Some([r.f32(p)?, r.f32(p + 4)?, r.f32(p + 8)?]);
    Some((v(at + 0x30)?, v(at + 0x40)?))
}

/// The box of a mesh, or `None` when it has no vertices.
pub fn mesh_bounds(m: &Mesh) -> Option<([f32; 3], [f32; 3])> {
    let mut lo = [f32::MAX; 3];
    let mut hi = [f32::MIN; 3];
    for v in m.positions.as_chunks::<3>().0 {
        for k in 0..3 {
            lo[k] = lo[k].min(v[k]);
            hi[k] = hi[k].max(v[k]);
        }
    }
    (lo[0] <= hi[0]).then_some((lo, hi))
}

/// The drawable info and the mesh of LOD `lod`, for callers that want both.
pub fn drawable_and_mesh(r: &Resource, ty: AssetType, index: usize, lod: usize) -> Option<(drawable::Drawable, Mesh)> {
    let at = *drawable_points(r, ty).get(index)?;
    Some((drawable::drawable_at(r, at)?, mesh_at(r, at, lod)?))
}
