//! Tests of the readers on files built here byte by byte: every offset the
//! readers use is written by the fixture, so a wrong offset fails a test rather
//! than passing silently. The fixtures are the layout the readers document; the
//! upstream project proves those offsets against retail GTA V files (see
//! THIRD_PARTY_NOTICES.md), which this environment does not have.

use super::*;
use crate::geometry::{self, Layout};
use crate::pixels::{self, Image};
use crate::{gltf, ytd, ytyp};

const SYS: u64 = SYSTEM_BASE;
const GFX: u64 = GRAPHICS_BASE;

/// Flags for `n` pages of 0x2000 bytes.
fn flags(n: u32) -> u32 {
    n << 17
}

/// The flags that declare `len` bytes, rounded up to whole 0x2000 pages.
fn flags_for(len: usize) -> u32 {
    flags((len as u32).div_ceil(0x2000).max(1))
}

/// `bytes` padded to the pages its flags declare.
fn padded(bytes: &[u8], flags: u32) -> Vec<u8> {
    let mut out = bytes.to_vec();
    out.resize(page_size(flags) as usize, 0);
    out
}

fn build(version: u32, system: &[u8], graphics: &[u8], sys_flags: u32, gfx_flags: u32) -> Vec<u8> {
    let mut pages = system.to_vec();
    pages.extend_from_slice(graphics);
    let mut out = b"RSC7".to_vec();
    for w in [version, sys_flags, gfx_flags] {
        out.extend_from_slice(&w.to_le_bytes());
    }
    out.extend(miniz_oxide::deflate::compress_to_vec(&pages, 6));
    out
}

/// A page block with an allocator, so a fixture can lay its records out the way
/// a resource does.
struct Page {
    bytes: Vec<u8>,
}

impl Page {
    fn new(size: usize) -> Self {
        Self { bytes: Vec::with_capacity(size) }
    }

    fn alloc(&mut self, len: usize, align: usize) -> u64 {
        while self.bytes.len() % align != 0 {
            self.bytes.push(0);
        }
        let at = self.bytes.len();
        self.bytes.resize(at + len, 0);
        at as u64
    }

    fn u16(&mut self, at: u64, v: u16) {
        self.bytes[at as usize..at as usize + 2].copy_from_slice(&v.to_le_bytes());
    }

    fn u32(&mut self, at: u64, v: u32) {
        self.bytes[at as usize..at as usize + 4].copy_from_slice(&v.to_le_bytes());
    }

    fn u64(&mut self, at: u64, v: u64) {
        self.bytes[at as usize..at as usize + 8].copy_from_slice(&v.to_le_bytes());
    }

    fn f32(&mut self, at: u64, v: f32) {
        self.u32(at, v.to_bits());
    }

    fn bytes(&mut self, at: u64, data: &[u8]) {
        self.bytes[at as usize..at as usize + data.len()].copy_from_slice(data);
    }

    fn str(&mut self, s: &str) -> u64 {
        let at = self.alloc(s.len() + 1, 1);
        self.bytes(at, s.as_bytes());
        at
    }

    fn ptrs(&mut self, list: &[u64]) -> u64 {
        let at = self.alloc(list.len() * 8, 8);
        for (i, p) in list.iter().enumerate() {
            self.u64(at + i as u64 * 8, *p);
        }
        at
    }
}

/// A vertex: position, normal, uv, as the `full` declaration stores them.
#[derive(Clone, Copy)]
struct Vertex([f32; 3], [f32; 3], [f32; 2]);

/// A model file with one drawable, one model, one geometry.
struct Model {
    page: Page,
    vertices: Vec<Vertex>,
    /// Nibbles of the vertex declaration, element 0 first.
    types: u64,
    stride: u16,
    primitive: u16,
    shader_count: u16,
    shader_index: u32,
}

impl Model {
    fn new(vertices: Vec<Vertex>, types: u64, stride: u16) -> Self {
        Self { page: Page::new(0x4000), vertices, types, stride, primitive: 3, shader_count: 2, shader_index: 1 }
    }

    fn build(mut self) -> Vec<u8> {
        let drawable = self.page.alloc(0xB0, 16);
        // bounds
        for (i, v) in [-2.0f32, -3.0, -4.0].into_iter().enumerate() {
            self.page.f32(drawable + 0x30 + i as u64 * 4, v);
        }
        for (i, v) in [2.0f32, 3.0, 4.0].into_iter().enumerate() {
            self.page.f32(drawable + 0x40 + i as u64 * 4, v);
        }
        let name = self.page.str("fixture");
        self.page.u64(drawable + 0xA8, SYS + name);

        // shader group: two shaders, no texture dictionary
        let shaders = self.page.ptrs(&[SYS, SYS]);
        let group = self.page.alloc(0x20, 8);
        self.page.u64(group + 0x08, 0);
        self.page.u64(group + 0x10, SYS + shaders);
        self.page.u16(group + 0x18, self.shader_count);
        self.page.u64(drawable + 0x10, SYS + group);

        // vertex buffer, declaration, index buffer
        let stride = usize::from(self.stride);
        let count = self.vertices.len() as u32;
        let mut data = Vec::new();
        for v in &self.vertices {
            let mut row = Vec::with_capacity(stride);
            for k in 0..3 {
                row.extend_from_slice(&v.0[k].to_le_bytes());
            }
            if stride >= 24 {
                for k in 0..3 {
                    row.extend_from_slice(&v.1[k].to_le_bytes());
                }
            }
            if stride >= 32 {
                for k in 0..2 {
                    row.extend_from_slice(&v.2[k].to_le_bytes());
                }
            }
            row.resize(stride, 0);
            data.extend_from_slice(&row);
        }
        let vdata = self.page.alloc(data.len(), 16);
        self.page.bytes(vdata, &data);
        let decl = self.page.alloc(0x10, 8);
        self.page.u32(decl, 1);
        self.page.u64(decl + 8, self.types);
        let vb = self.page.alloc(0x38, 8);
        self.page.u16(vb + 0x08, self.stride);
        self.page.u32(vb + 0x18, count);
        self.page.u64(vb + 0x20, SYS + vdata);
        self.page.u64(vb + 0x30, SYS + decl);

        let tris: Vec<u16> = (0..count as u16).collect();
        let mut idx = Vec::new();
        for i in &tris {
            idx.extend_from_slice(&i.to_le_bytes());
        }
        let idata = self.page.alloc(idx.len().max(2), 16);
        self.page.bytes(idata, &idx);
        let ib = self.page.alloc(0x18, 8);
        self.page.u32(ib + 0x08, tris.len() as u32);
        self.page.u64(ib + 0x10, SYS + idata);

        let geom = self.page.alloc(0x98, 8);
        self.page.u32(geom + 0x10, self.shader_index);
        self.page.u64(geom + 0x18, SYS + vb);
        self.page.u64(geom + 0x38, SYS + ib);
        self.page.u32(geom + 0x58, tris.len() as u32);
        self.page.u32(geom + 0x5C, tris.len() as u32 / 3);
        self.page.u16(geom + 0x60, count as u16);
        self.page.u16(geom + 0x62, self.primitive);

        let geoms = self.page.ptrs(&[SYS + geom]);
        let model = self.page.alloc(0x18, 8);
        self.page.u64(model + 0x08, SYS + geoms);
        self.page.u16(model + 0x10, 1);
        let models = self.page.ptrs(&[SYS + model]);
        let lod = self.page.alloc(0x10, 8);
        self.page.u64(lod, SYS + models);
        self.page.u16(lod + 8, 1);
        self.page.u64(drawable + 0x50, SYS + lod);

        let sys_flags = flags_for(self.page.bytes.len());
        build(165, &padded(&self.page.bytes, sys_flags), &[], sys_flags, 0)
    }
}

/// Element nibbles for position (three floats), normal (three floats) and UV
/// (two floats), as the readers' first table reads them.
const FULL_TYPES: u64 = 0x0000_0000_0000_0466;

fn triangle() -> Vec<Vertex> {
    vec![
        Vertex([0.0, 0.0, 0.0], [0.0, 0.0, 1.0], [0.0, 0.0]),
        Vertex([1.0, 0.0, 0.0], [0.0, 0.0, 1.0], [1.0, 0.0]),
        Vertex([0.0, 2.0, 0.0], [0.0, 0.0, 1.0], [0.0, 1.0]),
    ]
}

#[test]
fn page_size_fields() {
    assert_eq!(page_size(0), 0);
    assert_eq!(page_size(1 << 27), 0x200);
    assert_eq!(page_size(1 << 17), 0x2000);
    assert_eq!(page_size((1 << 17) | 3), 0x10000);
}

#[test]
fn classify_kinds() {
    assert_eq!(classify(b""), Kind::Empty);
    assert_eq!(classify(b"FXAP\x01rest"), Kind::Escrow);
    assert_eq!(classify(b"<?xml version=\"1.0\"?>"), Kind::Xml);
    assert_eq!(classify(b"\xEF\xBB\xBF<CMapTypes>"), Kind::Xml);
    let file = build(165, &vec![0; 0x2000], &[], flags(1), 0);
    assert_eq!(classify(&file), Kind::Resource(Header { version: 165, system_flags: flags(1), graphics_flags: 0 }));
}

#[test]
fn open_reads_both_blocks() {
    let file = build(165, &vec![0xaa; 0x4000], &vec![0xbb; 0x2000], flags(2), flags(1));
    let r = open(&file, AssetType::Ydr).unwrap();
    assert_eq!(r.system.len(), 0x4000);
    assert_eq!(r.graphics.len(), 0x2000);
    assert!(r.system.iter().all(|b| *b == 0xaa));
    assert!(r.graphics.iter().all(|b| *b == 0xbb));
}

#[test]
fn open_skips_with_reason() {
    assert_eq!(open(b"FXAP1234", AssetType::Ydr).unwrap_err(), Skip::Escrow);
    assert_eq!(open(b"", AssetType::Ydr).unwrap_err(), Skip::Empty);
    assert_eq!(open(b"<?xml?>", AssetType::Ydr).unwrap_err(), Skip::Xml);
    assert_eq!(open(b"abcd", AssetType::Ydr).unwrap_err(), Skip::NotResource(*b"abcd"));
    // A texture dictionary's version is not a model's.
    let file = build(13, &vec![0; 0x2000], &[], flags(1), 0);
    assert_eq!(open(&file, AssetType::Ydr).unwrap_err(), Skip::Version { found: 13, expected: 165 });
    // Cut inside the compressed data: pages that do not compress (a counter),
    // so the cut really removes bytes the pages need.
    let mut noisy = vec![0u8; 0x4000];
    for (i, b) in noisy.iter_mut().enumerate() {
        *b = (i.wrapping_mul(2_654_435_761) >> 13) as u8;
    }
    let long = build(165, &noisy, &[], flags(2), 0);
    assert!(matches!(
        open(&long[..long.len() - 400], AssetType::Ydr),
        Err(Skip::Truncated { .. }) | Err(Skip::Damaged)
    ));
    // Not deflate at all.
    let mut broken = b"RSC7".to_vec();
    broken.extend_from_slice(&165u32.to_le_bytes());
    broken.extend_from_slice(&flags(1).to_le_bytes());
    broken.extend_from_slice(&0u32.to_le_bytes());
    broken.extend_from_slice(b"this is not compressed data at all");
    assert!(matches!(open(&broken, AssetType::Ydr), Err(Skip::Damaged)));
}

#[test]
fn pointers_are_bounds_checked() {
    let file = build(165, &vec![0; 0x2000], &[], flags(1), 0);
    let r = open(&file, AssetType::Ydr).unwrap();
    assert!(r.u64(0).is_none());
    assert!(r.u64(SYS + 0x1ff8).is_some());
    assert!(r.u32(SYS + 0x1fff).is_none());
    assert!(r.bytes(GFX, 4).is_none(), "no graphics pages in this file");
    assert!(r.bytes(0x7000_0000, 1).is_none());
    assert_eq!(r.c_str(SYS, 16).as_deref(), Some(""), "zero page: an empty string");
}

#[test]
fn mesh_full_layout() {
    let file = Model::new(triangle(), FULL_TYPES, 32).build();
    let r = open(&file, AssetType::Ydr).unwrap();
    let m = geometry::mesh_at(&r, SYSTEM_BASE, 0).unwrap();
    assert_eq!(m.layout, Layout::Full);
    assert_eq!(m.vertices(), 3);
    assert_eq!(m.triangles(), 1);
    assert_eq!(m.positions, vec![0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 2.0, 0.0]);
    assert_eq!(m.normals, vec![0.0, 0.0, 1.0, 0.0, 0.0, 1.0, 0.0, 0.0, 1.0]);
    assert_eq!(m.uvs, vec![0.0, 0.0, 1.0, 0.0, 0.0, 1.0]);
    assert_eq!(m.indices, vec![0, 1, 2]);
    assert_eq!(m.submeshes.len(), 1);
    assert_eq!(m.submeshes[0].material, 1, "the geometry's shader index");
    assert_eq!(m.skipped, 0);
    // The stored box is what the file says.
    let (lo, hi) = geometry::bounds_at(&r, SYSTEM_BASE).unwrap();
    assert_eq!(lo, [-2.0, -3.0, -4.0]);
    assert_eq!(hi, [2.0, 3.0, 4.0]);
}

#[test]
fn mesh_unconfirmed_declaration_keeps_positions() {
    // Nibbles that do not add up to the 32-byte stride: the UV and normal
    // offsets cannot be trusted, so only the position is decoded.
    let file = Model::new(triangle(), 0x26, 32).build();
    let r = open(&file, AssetType::Ydr).unwrap();
    let m = geometry::mesh_at(&r, SYSTEM_BASE, 0).unwrap();
    assert_eq!(m.layout, Layout::Positions);
    assert_eq!(m.vertices(), 3);
    assert_eq!(m.triangles(), 1);
    assert!(m.uvs.is_empty());
    assert!(m.normals.is_empty());
}

#[test]
fn mesh_positions_only_stride() {
    // Twelve bytes: position only, declaration 6 alone adds up to the stride.
    let file = Model::new(triangle(), 0x6, 12).build();
    let r = open(&file, AssetType::Ydr).unwrap();
    let m = geometry::mesh_at(&r, SYSTEM_BASE, 0).unwrap();
    assert_eq!(m.layout, Layout::Positions);
    assert_eq!(m.vertices(), 3);
}

#[test]
fn non_triangle_geometries_are_skipped() {
    let mut model = Model::new(triangle(), FULL_TYPES, 32);
    model.primitive = 5;
    let file = model.build();
    let r = open(&file, AssetType::Ydr).unwrap();
    let m = geometry::mesh_at(&r, SYSTEM_BASE, 0).unwrap();
    assert_eq!(m.skipped, 1);
    assert_eq!(m.triangles(), 0);
}

#[test]
fn drawable_info_matches_the_fixture() {
    let file = Model::new(triangle(), FULL_TYPES, 32).build();
    let r = open(&file, AssetType::Ydr).unwrap();
    let d = drawable::ydr(&r).unwrap();
    assert_eq!(d.name.as_deref(), Some("fixture"));
    assert_eq!(d.shaders, 2);
    let high = d.lods[0].as_ref().unwrap();
    assert_eq!(high.models, 1);
    assert_eq!(high.geometries, 1);
    assert_eq!(high.vertices, 3);
    assert_eq!(high.triangles, 1);
    assert!(d.lods[1].is_none());
}

#[test]
fn texture_dictionary_and_pixels() {
    // One 4x4 DXT1 texture: red, green, blue, white.
    let mut block = Vec::new();
    block.extend_from_slice(&0xF800u16.to_le_bytes()); // red
    block.extend_from_slice(&0x07E0u16.to_le_bytes()); // green
    block.extend_from_slice(&0b1110_0100u32.to_le_bytes());
    let mut page = Page::new(0x2000);
    let mut gfx_bytes = vec![0u8; 0x40];
    gfx_bytes[..block.len()].copy_from_slice(&block);
    let pixels_at = 0u64;
    // The dictionary itself sits at SYSTEM_BASE, so it is allocated first.
    let dict = page.alloc(0x40, 8);
    assert_eq!(dict, 0);
    let tex = page.alloc(0x90, 8);
    let name = page.str("checker");
    page.u64(tex + 0x28, SYS + name);
    page.u16(tex + 0x50, 4);
    page.u16(tex + 0x52, 4);
    page.u16(tex + 0x54, 1);
    page.u16(tex + 0x56, 8);
    page.u32(tex + 0x58, u32::from_le_bytes(*b"DXT1"));
    page.bytes(tex + 0x5D, &[1]);
    page.u64(tex + 0x70, GFX + pixels_at);
    let hashes = page.alloc(4, 4);
    page.u32(hashes, 0x1234);
    let list = page.ptrs(&[SYS + tex]);
    page.u64(dict + 0x20, SYS + hashes);
    page.u16(dict + 0x28, 1);
    page.u64(dict + 0x30, SYS + list);
    page.u16(dict + 0x38, 1);
    let (sys_flags, gfx_flags) = (flags_for(page.bytes.len()), flags_for(gfx_bytes.len()));
    let file = build(13, &padded(&page.bytes, sys_flags), &padded(&gfx_bytes, gfx_flags), sys_flags, gfx_flags);
    let r = open(&file, AssetType::Ytd).unwrap();
    let list = ytd::textures(&r).unwrap();
    assert_eq!(list.len(), 1);
    let t = &list[0];
    assert_eq!(t.name.as_deref(), Some("checker"));
    assert_eq!((t.width, t.height), (4, 4));
    assert_eq!(t.format.name(), "DXT1");
    assert_eq!(t.levels, 1);
    assert_eq!(t.bytes(), Some(8));
    let (w, h, data) = t.mip(&r, 0).unwrap();
    let img = pixels::decode("DXT1", u32::from(w), u32::from(h), data).unwrap();
    assert_eq!(img.rgba.len(), 4 * 4 * 4);
    // Texel 0 is the first colour (red), texel 1 the second (green).
    assert_eq!(&img.rgba[0..4], &[255, 0, 0, 255]);
    assert_eq!(&img.rgba[4..8], &[0, 255, 0, 255]);
}

#[test]
fn bc_decoders_known_blocks() {
    // BC1: a block of one colour (both endpoints equal, no index bits).
    let bc1 = [0x00, 0xF8, 0x00, 0xF8, 0, 0, 0, 0];
    let img = pixels::decode("DXT1", 4, 4, &bc1).unwrap();
    assert_eq!(&img.rgba[0..4], &[255, 0, 0, 255]);
    assert_eq!(img.rgba.len(), 64);

    // BC3: alpha 0 and 255 endpoints, colour block as above.
    let mut bc3 = vec![0x00, 0xFF, 0, 0, 0, 0, 0, 0];
    bc3.extend_from_slice(&[0xE0, 0x07, 0xE0, 0x07, 0, 0, 0, 0]);
    let img = pixels::decode("DXT5", 4, 4, &bc3).unwrap();
    assert_eq!(&img.rgba[0..4], &[0, 255, 0, 0], "alpha index 0 is the first endpoint, 0");
    assert_eq!(img.rgba[7], 0, "the next texel's alpha index is 0 too");
    // A BC3 block whose alpha endpoints are 255 then 0 keeps alpha opaque.
    let mut opaque = vec![0xFF, 0x00, 0, 0, 0, 0, 0, 0];
    opaque.extend_from_slice(&[0xE0, 0x07, 0xE0, 0x07, 0, 0, 0, 0]);
    assert_eq!(pixels::decode("DXT5", 4, 4, &opaque).unwrap().rgba[3], 255);

    // BC4: one channel, two endpoints 0 and 255.
    let bc4 = [0x00, 0xFF, 0, 0, 0, 0, 0, 0];
    let img = pixels::decode("ATI1", 4, 4, &bc4).unwrap();
    assert_eq!(&img.rgba[0..4], &[0, 0, 0, 255]);

    // Uncompressed A8R8G8B8 is BGRA in memory.
    let px = [10u8, 20, 30, 255];
    let img = pixels::decode("A8R8G8B8", 1, 1, &px).unwrap();
    assert_eq!(&img.rgba[..], &[30, 20, 10, 255]);

    // Short data is an error, never a panic.
    assert!(matches!(pixels::decode("DXT5", 4, 4, &[0; 4]), Err(pixels::PixelError::Short { .. })));
    assert!(matches!(pixels::decode("BC7", 4, 4, &[0; 16]), Err(pixels::PixelError::Unsupported(_))));
}

#[test]
fn png_is_a_png() {
    let img = Image { width: 2, height: 1, rgba: vec![255, 0, 0, 255, 0, 255, 0, 255] };
    let png = pixels::png(&img);
    assert_eq!(&png[..8], &[0x89, b'P', b'N', b'G', 0x0d, 0x0a, 0x1a, 0x0a]);
    assert_eq!(&png[12..16], b"IHDR");
    assert_eq!(&png[png.len() - 8..png.len() - 4], b"IEND");
    // Every chunk's CRC matches its contents.
    let mut at = 8;
    while at + 8 <= png.len() {
        let len = u32::from_be_bytes([png[at], png[at + 1], png[at + 2], png[at + 3]]) as usize;
        let end = at + 8 + len;
        let crc = u32::from_be_bytes([png[end], png[end + 1], png[end + 2], png[end + 3]]);
        assert_eq!(crc32_check(&png[at + 4..end]), crc);
        at = end + 4;
    }
}

/// The PNG test's own CRC (bitwise, no shared table), so a bug in the encoder
/// cannot hide itself.
fn crc32_check(bytes: &[u8]) -> u32 {
    let mut c = 0xFFFF_FFFFu32;
    for b in bytes {
        c ^= u32::from(*b);
        for _ in 0..8 {
            c = if c & 1 != 0 { 0xEDB8_8320 ^ (c >> 1) } else { c >> 1 };
        }
    }
    c ^ 0xFFFF_FFFF
}

#[test]
fn glb_has_geometry_and_textures() {
    let file = Model::new(triangle(), FULL_TYPES, 32).build();
    let r = open(&file, AssetType::Ydr).unwrap();
    let m = geometry::mesh_at(&r, SYSTEM_BASE, 0).unwrap();
    let tex = gltf::GltfTexture {
        name: "red".into(),
        image: Image { width: 1, height: 1, rgba: vec![255, 0, 0, 255] },
    };
    let out = gltf::glb(&m, "fixture", &[tex]);
    assert_eq!(&out.glb[..4], b"glTF");
    assert_eq!(out.triangles, 1);
    assert_eq!(out.vertices, 3);
    assert_eq!(out.textures, 1);
    let len = u32::from_le_bytes([out.glb[8], out.glb[9], out.glb[10], out.glb[11]]) as usize;
    assert_eq!(len, out.glb.len());
    let json_len = u32::from_le_bytes([out.glb[12], out.glb[13], out.glb[14], out.glb[15]]) as usize;
    let json: serde_json::Value = serde_json::from_slice(&out.glb[20..20 + json_len]).unwrap();
    assert_eq!(json["asset"]["version"], "2.0");
    assert_eq!(json["meshes"][0]["primitives"][0]["attributes"]["POSITION"], 0);
    assert_eq!(json["accessors"][0]["count"], 3);
    assert_eq!(json["images"][0]["mimeType"], "image/png");
    assert_eq!(json["materials"][1]["pbrMetallicRoughness"]["baseColorTexture"]["index"], 0);
    // Z-up to Y-up: the fixture's y=2 vertex becomes z=2.
    let bin = 20 + json_len + 8;
    let f = |i: usize| f32::from_le_bytes([out.glb[bin + 4 * i], out.glb[bin + 4 * i + 1], out.glb[bin + 4 * i + 2], out.glb[bin + 4 * i + 3]]);
    assert_eq!([f(6), f(7), f(8)], [0.0, 0.0, -2.0]);
}

#[test]
fn damaged_copies_never_panic() {
    let file = Model::new(triangle(), FULL_TYPES, 32).build();
    // Every truncation of the file, and every single-byte corruption of the
    // pages, must come back as an error or a partial read.
    for cut in (0..file.len()).step_by(7) {
        let _ = open(&file[..cut], AssetType::Ydr);
    }
    for at in (16..file.len()).step_by(11) {
        let mut copy = file.clone();
        copy[at] ^= 0xff;
        if let Ok(r) = open(&copy, AssetType::Ydr) {
            readers(&r, AssetType::Ydr);
            let _ = geometry::mesh_at(&r, SYSTEM_BASE, 0);
        }
    }
}

#[test]
fn asset_types_by_extension() {
    use std::path::Path;
    assert_eq!(AssetType::from_path(Path::new("a.YDR")), Some(AssetType::Ydr));
    assert_eq!(AssetType::from_path(Path::new("a.yft")), Some(AssetType::Yft));
    assert_eq!(AssetType::from_path(Path::new("a.ydd")), Some(AssetType::Ydd));
    assert_eq!(AssetType::from_path(Path::new("a.ytd")), Some(AssetType::Ytd));
    assert_eq!(AssetType::from_path(Path::new("a.ycd")), Some(AssetType::Ycd));
    assert_eq!(AssetType::from_path(Path::new("a.lua")), None);
}

#[test]
fn ytyp_xml_reads_archetypes() {
    let types = ytyp::read(&fixtures::ytyp_xml()).expect("the meta is readable");
    assert_eq!(types.name.as_deref(), Some("fixture_types"));
    assert_eq!(types.archetypes.len(), 2, "a nested extension item is not an archetype");

    let prop = &types.archetypes[0];
    assert_eq!(prop.name, "prop_fixture");
    assert_eq!(prop.texture_dictionary.as_deref(), Some("prop_fixture_tex"));
    assert_eq!(prop.physics_dictionary.as_deref(), Some("prop_fixture"));
    assert_eq!(prop.asset_name.as_deref(), Some("prop_fixture"));
    assert_eq!(prop.asset_type, "drawable");
    assert_eq!(prop.flags, Some(537_001_984));
    assert_eq!(prop.lod_distance, Some(40.0));
    let (lo, hi) = prop.bounds.expect("bounds");
    assert_eq!((lo, hi), ([-0.5, -0.25, 0.0], [0.5, 0.25, 1.5]));
    assert_eq!(prop.clip_dictionary, None, "an empty tag is no dictionary");

    let broken = &types.archetypes[1];
    assert_eq!(broken.asset_type, "fragment");
    assert_eq!(broken.clip_dictionary.as_deref(), Some("prop_clips"));
    assert_eq!(broken.drawable_dictionary.as_deref(), Some("prop_dict"));
    assert_eq!(broken.texture_dictionary, None);

    assert_eq!(types.archetype("PROP_FIXTURE").map(|a| a.name.as_str()), Some("prop_fixture"));
    assert!(types.archetype("nothing").is_none());
}

#[test]
fn ytyp_binary_layout_is_read() {
    let types = ytyp::read(&fixtures::ytyp_binary()).expect("the resource is readable");
    assert_eq!(types.name.as_deref(), Some("fixture_types"));
    assert_eq!(types.archetypes.len(), 1);
    let prop = &types.archetypes[0];
    assert_eq!(prop.name, "prop_fixture");
    assert_eq!(prop.texture_dictionary.as_deref(), Some("prop_fixture_tex"));
    assert_eq!(prop.asset_name.as_deref(), Some("prop_fixture"));
    assert_eq!(prop.asset_type, "1", "the binary form keeps the enum number");
    assert_eq!(prop.flags, Some(32));
    assert_eq!(prop.bounds, Some(([-1.0, -2.0, -3.0], [1.0, 2.0, 3.0])));
    assert_eq!(prop.clip_dictionary, None, "a null pointer is no dictionary");
}

#[test]
fn ytyp_rejects_what_it_cannot_read() {
    assert!(ytyp::read(b"not a map types file at all").is_none());
    assert!(ytyp::read(b"<CMapTypes><archetypes/></CMapTypes>").is_none(), "no archetypes");
    // A resource cut in half is refused, not guessed at.
    let full = fixtures::ytyp_binary();
    assert!(ytyp::read(&full[..full.len() / 2]).is_none());
    assert!(ytyp::read(b"").is_none());
}
