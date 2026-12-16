//! Writes small stream files built here, for the tests and for the app's
//! development fixtures: a model with an embedded texture, a texture
//! dictionary, and a clip dictionary. Nothing in them comes from the game; they
//! exist so the readers and the whole pipeline can be exercised without retail
//! files.

use crate::{page_size, AssetType, GRAPHICS_BASE, SYSTEM_BASE};

struct Page {
    bytes: Vec<u8>,
}

impl Page {
    fn new() -> Self {
        Self { bytes: Vec::new() }
    }

    fn alloc(&mut self, len: usize, align: usize) -> u64 {
        while self.bytes.len() % align != 0 {
            self.bytes.push(0);
        }
        let at = self.bytes.len();
        self.bytes.resize(at + len, 0);
        at as u64
    }

    fn u8s(&mut self, at: u64, v: u8) {
        self.bytes[at as usize] = v;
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

    fn raw(&mut self, at: u64, data: &[u8]) {
        self.bytes[at as usize..at as usize + data.len()].copy_from_slice(data);
    }

    fn str(&mut self, s: &str) -> u64 {
        let at = self.alloc(s.len() + 1, 1);
        self.raw(at, s.as_bytes());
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

fn flags(len: usize) -> u32 {
    (len as u32).div_ceil(0x2000).max(1) << 17
}

fn wrap(version: u32, system: &Page, graphics: &[u8]) -> Vec<u8> {
    let (sf, gf) = (flags(system.bytes.len()), if graphics.is_empty() { 0 } else { flags(graphics.len()) });
    let mut pages = system.bytes.clone();
    pages.resize(page_size(sf) as usize, 0);
    if !graphics.is_empty() {
        let mut g = graphics.to_vec();
        g.resize(page_size(gf) as usize, 0);
        pages.extend_from_slice(&g);
    }
    let mut out = b"RSC7".to_vec();
    for w in [version, sf, gf] {
        out.extend_from_slice(&w.to_le_bytes());
    }
    out.extend(miniz_oxide::deflate::compress_to_vec(&pages, 6));
    out
}

/// A 4x4 DXT1 block: red, green, blue, white (one block, 8 bytes).
fn dxt1_block() -> Vec<u8> {
    let mut block = Vec::new();
    block.extend_from_slice(&0xF800u16.to_le_bytes());
    block.extend_from_slice(&0x07E0u16.to_le_bytes());
    block.extend_from_slice(&0b1110_0100u32.to_le_bytes());
    block
}

/// A 4x4 DXT1 texture record at `at`, with its pixels at `pixels` in the
/// graphics pages.
fn texture_record(page: &mut Page, at: u64, name: &str, pixels: u64) {
    let name_at = page.str(name);
    page.u64(at + 0x28, SYSTEM_BASE + name_at);
    page.u16(at + 0x50, 4);
    page.u16(at + 0x52, 4);
    page.u16(at + 0x54, 1);
    page.u16(at + 0x56, 8);
    page.u32(at + 0x58, u32::from_le_bytes(*b"DXT1"));
    page.u8s(at + 0x5D, 1);
    page.u64(at + 0x70, GRAPHICS_BASE + pixels);
}

/// A texture dictionary with one 4x4 DXT1 texture, under any name.
pub fn ytd_named(name: &str) -> Vec<u8> {
    let mut page = Page::new();
    let dict = page.alloc(0x40, 8);
    let tex = page.alloc(0x90, 8);
    texture_record(&mut page, tex, name, 0);
    let hashes = page.alloc(4, 4);
    page.u32(hashes, 0x1234_5678);
    let tex_list = page.alloc(8, 8);
    page.u64(tex_list, SYSTEM_BASE + tex);
    page.u64(dict + 0x20, SYSTEM_BASE + hashes);
    page.u16(dict + 0x28, 1);
    page.u64(dict + 0x30, SYSTEM_BASE + tex_list);
    page.u16(dict + 0x38, 1);
    let mut graphics = dxt1_block();
    graphics.resize(0x2000, 0);
    wrap(13, &page, &graphics)
}

/// A texture dictionary with one 4x4 DXT1 texture called `checker`.
pub fn ytd() -> Vec<u8> {
    let mut page = Page::new();
    let dict = page.alloc(0x40, 8);
    let tex = page.alloc(0x90, 8);
    let hashes = page.alloc(4, 4);
    page.u32(hashes, 0x1234_5678);
    let list = page.ptrs(&[SYSTEM_BASE + tex]);
    page.u64(dict + 0x20, SYSTEM_BASE + hashes);
    page.u16(dict + 0x28, 1);
    page.u64(dict + 0x30, SYSTEM_BASE + list);
    page.u16(dict + 0x38, 1);
    texture_record(&mut page, tex, "checker", 0);
    let mut graphics = dxt1_block();
    graphics.resize(0x2000, 0);
    wrap(13, &page, &graphics)
}

/// A model with one drawable, one geometry (a triangle with normal and UV),
/// one shader and one embedded 4x4 DXT1 texture.
pub fn ydr() -> Vec<u8> {
    let mut page = Page::new();
    let drawable = page.alloc(0xB0, 16);
    for (i, v) in [-1.0f32, -1.0, 0.0].into_iter().enumerate() {
        page.f32(drawable + 0x30 + i as u64 * 4, v);
    }
    for (i, v) in [1.0f32, 1.0, 0.0].into_iter().enumerate() {
        page.f32(drawable + 0x40 + i as u64 * 4, v);
    }
    let name = page.str("fixture_model");
    page.u64(drawable + 0xA8, SYSTEM_BASE + name);

    // shader group with one shader and one texture
    let dict = page.alloc(0x40, 8);
    let tex = page.alloc(0x90, 8);
    texture_record(&mut page, tex, "fixture_texture", 0);
    let hashes = page.alloc(4, 4);
    page.u32(hashes, 0x1234_5678);
    let tex_list = page.ptrs(&[SYSTEM_BASE + tex]);
    page.u64(dict + 0x20, SYSTEM_BASE + hashes);
    page.u16(dict + 0x28, 1);
    page.u64(dict + 0x30, SYSTEM_BASE + tex_list);
    page.u16(dict + 0x38, 1);
    let shaders = page.ptrs(&[SYSTEM_BASE]);
    let group = page.alloc(0x20, 8);
    page.u64(group + 0x08, SYSTEM_BASE + dict);
    page.u64(group + 0x10, SYSTEM_BASE + shaders);
    page.u16(group + 0x18, 1);
    page.u64(drawable + 0x10, SYSTEM_BASE + group);

    // three vertices: position, normal, uv
    let vertices: [([f32; 3], [f32; 3], [f32; 2]); 3] = [
        ([-1.0, -1.0, 0.0], [0.0, 0.0, 1.0], [0.0, 1.0]),
        ([1.0, -1.0, 0.0], [0.0, 0.0, 1.0], [1.0, 1.0]),
        ([0.0, 1.0, 0.0], [0.0, 0.0, 1.0], [0.5, 0.0]),
    ];
    let mut data = Vec::new();
    for (p, n, uv) in vertices {
        for k in 0..3 {
            data.extend_from_slice(&p[k].to_le_bytes());
        }
        for k in 0..3 {
            data.extend_from_slice(&n[k].to_le_bytes());
        }
        for k in 0..2 {
            data.extend_from_slice(&uv[k].to_le_bytes());
        }
    }
    let vdata = page.alloc(data.len(), 16);
    page.raw(vdata, &data);
    let decl = page.alloc(0x10, 8);
    page.u32(decl, 1);
    page.u64(decl + 8, 0x466);
    let vb = page.alloc(0x38, 8);
    page.u16(vb + 0x08, 32);
    page.u32(vb + 0x18, 3);
    page.u64(vb + 0x20, SYSTEM_BASE + vdata);
    page.u64(vb + 0x30, SYSTEM_BASE + decl);
    let idx_data = page.alloc(6, 16);
    page.raw(idx_data, &[0, 0, 1, 0, 2, 0]);
    let ib = page.alloc(0x18, 8);
    page.u32(ib + 0x08, 3);
    page.u64(ib + 0x10, SYSTEM_BASE + idx_data);
    let geom = page.alloc(0x98, 8);
    page.u32(geom + 0x10, 0);
    page.u64(geom + 0x18, SYSTEM_BASE + vb);
    page.u64(geom + 0x38, SYSTEM_BASE + ib);
    page.u32(geom + 0x58, 3);
    page.u32(geom + 0x5C, 1);
    page.u16(geom + 0x60, 3);
    page.u16(geom + 0x62, 3);
    let geoms = page.ptrs(&[SYSTEM_BASE + geom]);
    let model = page.alloc(0x18, 8);
    page.u64(model + 0x08, SYSTEM_BASE + geoms);
    page.u16(model + 0x10, 1);
    let models = page.ptrs(&[SYSTEM_BASE + model]);
    let lod = page.alloc(0x10, 8);
    page.u64(lod, SYSTEM_BASE + models);
    page.u16(lod + 8, 1);
    page.u64(drawable + 0x50, SYSTEM_BASE + lod);

    let mut graphics = dxt1_block();
    graphics.resize(0x2000, 0);
    wrap(165, &page, &graphics)
}

/// A clip dictionary with one clip name and length, and no animation data (the
/// reader lists it; a pose needs real animation channels).
pub fn ycd() -> Vec<u8> {
    let mut page = Page::new();
    let dict = page.alloc(0x40, 8);
    let name = page.str("pack:/fixture.clip");
    let clip = page.alloc(0x68, 8);
    page.u32(clip + 0x10, 1);
    page.u64(clip + 0x18, SYSTEM_BASE + name);
    page.u16(clip + 0x20, 18);
    page.u64(clip + 0x50, 0);
    page.f32(clip + 0x58, 0.0);
    page.f32(clip + 0x5C, 2.0);
    page.f32(clip + 0x60, 1.0);
    // A bucket is a pointer to an entry: hash, clip, next.
    let entry = page.alloc(0x18, 8);
    page.u32(entry, 0xABCD_1234);
    page.u64(entry + 0x08, SYSTEM_BASE + clip);
    page.u64(entry + 0x10, 0);
    let buckets = page.ptrs(&[SYSTEM_BASE + entry]);
    page.u64(dict + 0x18, 0);
    page.u64(dict + 0x28, SYSTEM_BASE + buckets);
    page.u16(dict + 0x30, 1);
    page.u16(dict + 0x32, 1);
    wrap(46, &page, &[])
}

/// Every fixture, by file name.
/// A binary map types file: one archetype naming its texture dictionary.
pub fn ytyp_binary() -> Vec<u8> {
    let mut page = Page::new();
    // CMapTypes: extensions +0x00, archetypes +0x10, name +0x20.
    let head = page.alloc(0x40, 8);
    assert_eq!(head, 0);
    let types_name = page.str("fixture_types");
    let name = page.str("prop_fixture");
    let texture = page.str("prop_fixture_tex");
    let physics = page.str("prop_fixture");
    let asset = page.str("prop_fixture");
    let arch = page.alloc(0x80, 8);
    page.f32(arch + 0x00, 60.0);
    page.u32(arch + 0x04, 32);
    page.f32(arch + 0x10, -1.0);
    page.f32(arch + 0x14, -2.0);
    page.f32(arch + 0x18, -3.0);
    page.f32(arch + 0x1C, 1.0);
    page.f32(arch + 0x20, 2.0);
    page.f32(arch + 0x24, 3.0);
    page.u64(arch + 0x40, SYSTEM_BASE + name);
    page.u64(arch + 0x48, SYSTEM_BASE + texture);
    page.u64(arch + 0x60, SYSTEM_BASE + physics);
    page.u32(arch + 0x68, 1);
    page.u64(arch + 0x70, SYSTEM_BASE + asset);
    // The array: one pointer, then its count.
    let list = page.alloc(0x10, 8);
    page.u64(list, SYSTEM_BASE + arch);
    page.u16(list + 0x08, 1);
    page.u64(head + 0x10, SYSTEM_BASE + list);
    page.u64(head + 0x20, SYSTEM_BASE + types_name);
    wrap(2, &page, &[])
}

/// A map types meta as FiveM loads it, with a nested extension item.
pub fn ytyp_xml() -> Vec<u8> {
    const XML: &str = r#"<?xml version="1.0" encoding="UTF-8"?>
<CMapTypes>
  <extensions/>
  <archetypes>
    <Item type="CBaseArchetypeDef">
      <lodDist value="40.00000000"/>
      <flags value="537001984"/>
      <bbMin x="-0.5" y="-0.25" z="0.0" />
      <bbMax x="0.5" y="0.25" z="1.5" />
      <bsCentre x="0" y="0" z="0.75" />
      <bsRadius value="0.9" />
      <hdTextureDist value="5.0"/>
      <name>prop_fixture</name>
      <textureDictionary>prop_fixture_tex</textureDictionary>
      <clipDictionary/>
      <drawableDictionary/>
      <physicsDictionary>prop_fixture</physicsDictionary>
      <assetType>ASSET_TYPE_DRAWABLE</assetType>
      <assetName>prop_fixture</assetName>
      <extensions>
        <Item type="CExtensionDefSpawnPoint">
          <name>not_an_archetype</name>
        </Item>
      </extensions>
    </Item>
    <Item type="CBaseArchetypeDef">
      <lodDist value="120.0"/>
      <flags value="32"/>
      <name>prop_fixture_broken</name>
      <textureDictionary/>
      <clipDictionary>prop_clips</clipDictionary>
      <drawableDictionary>prop_dict</drawableDictionary>
      <physicsDictionary/>
      <assetType>ASSET_TYPE_FRAGMENT</assetType>
      <assetName>prop_fixture_broken</assetName>
    </Item>
  </archetypes>
  <name>fixture_types</name>
  <dependencies/>
  <compositeEntityTypes/>
</CMapTypes>
"#;
    XML.as_bytes().to_vec()
}

/// A model with no textures of its own: its `.ytd` has to be found by name or
/// through the archetype, which is what the resolution chain is for.
pub fn ydr_plain() -> Vec<u8> {
    let mut page = Page::new();
    let drawable = page.alloc(0xB0, 16);
    for (i, v) in [-1.0f32, -1.0, 0.0].into_iter().enumerate() {
        page.f32(drawable + 0x30 + i as u64 * 4, v);
    }
    for (i, v) in [1.0f32, 1.0, 0.0].into_iter().enumerate() {
        page.f32(drawable + 0x40 + i as u64 * 4, v);
    }
    let name = page.str("prop_bench");
    page.u64(drawable + 0xA8, SYSTEM_BASE + name);

    // A shader group that names no dictionary.
    let shaders = page.ptrs(&[SYSTEM_BASE]);
    let group = page.alloc(0x20, 8);
    page.u64(group + 0x08, 0);
    page.u64(group + 0x10, SYSTEM_BASE + shaders);
    page.u16(group + 0x18, 1);
    page.u64(drawable + 0x10, SYSTEM_BASE + group);

    let vertices: [([f32; 3], [f32; 3], [f32; 2]); 3] = [
        ([-1.0, -1.0, 0.0], [0.0, 0.0, 1.0], [0.0, 1.0]),
        ([1.0, -1.0, 0.0], [0.0, 0.0, 1.0], [1.0, 1.0]),
        ([0.0, 1.0, 0.0], [0.0, 0.0, 1.0], [0.5, 0.0]),
    ];
    let mut data = Vec::new();
    for (p, n, uv) in vertices {
        for k in 0..3 {
            data.extend_from_slice(&p[k].to_le_bytes());
        }
        for k in 0..3 {
            data.extend_from_slice(&n[k].to_le_bytes());
        }
        for k in 0..2 {
            data.extend_from_slice(&uv[k].to_le_bytes());
        }
    }
    let vdata = page.alloc(data.len(), 16);
    page.raw(vdata, &data);
    let decl = page.alloc(0x10, 8);
    page.u32(decl, 1);
    page.u64(decl + 8, 0x466);
    let vb = page.alloc(0x38, 8);
    page.u16(vb + 0x08, 32);
    page.u32(vb + 0x18, 3);
    page.u64(vb + 0x20, SYSTEM_BASE + vdata);
    page.u64(vb + 0x30, SYSTEM_BASE + decl);
    let idx_data = page.alloc(6, 16);
    page.raw(idx_data, &[0, 0, 1, 0, 2, 0]);
    let ib = page.alloc(0x18, 8);
    page.u32(ib + 0x08, 3);
    page.u64(ib + 0x10, SYSTEM_BASE + idx_data);
    let geom = page.alloc(0x98, 8);
    page.u32(geom + 0x10, 0);
    page.u64(geom + 0x18, SYSTEM_BASE + vb);
    page.u64(geom + 0x38, SYSTEM_BASE + ib);
    page.u32(geom + 0x58, 3);
    page.u32(geom + 0x5C, 1);
    page.u16(geom + 0x60, 3);
    page.u16(geom + 0x62, 3);
    // Arrays carry their count after the pointers, so they are sized for both.
    let geoms = page.alloc(0x18, 8);
    page.u64(geoms, SYSTEM_BASE + geom);
    page.u16(geoms + 0x10, 1);
    let model = page.alloc(0x20, 8);
    page.u64(model + 0x08, SYSTEM_BASE + geoms);
    page.u16(model + 0x10, 1);
    let models = page.alloc(0x10, 8);
    page.u64(models, SYSTEM_BASE + model);
    page.u16(models + 0x08, 1);
    // A LOD holds the model list; the drawable holds the LOD.
    let lod = page.alloc(0x10, 8);
    page.u64(lod, SYSTEM_BASE + models);
    page.u16(lod + 0x08, 1);
    page.u64(drawable + 0x50, SYSTEM_BASE + lod);
    wrap(165, &page, &[])
}

/// A model carrying three textures of its own and two materials that use
/// different ones: a red body and a blue side. Choosing by index alone paints
/// both with the first texture, which is the bug this fixture pins.
pub fn ydr_multi() -> Vec<u8> {
    let mut page = Page::new();
    let drawable = page.alloc(0xB0, 16);
    for (i, v) in [-2.0f32, -1.0, 0.0].into_iter().enumerate() {
        page.f32(drawable + 0x30 + i as u64 * 4, v);
    }
    for (i, v) in [2.0f32, 1.0, 0.0].into_iter().enumerate() {
        page.f32(drawable + 0x40 + i as u64 * 4, v);
    }
    let name = page.str("box_multi");
    page.u64(drawable + 0xA8, SYSTEM_BASE + name);

    let dict = page.alloc(0x40, 8);
    let red = page.alloc(0x90, 8);
    texture_record(&mut page, red, "box_multi", 0);
    let blue = page.alloc(0x90, 8);
    texture_record(&mut page, blue, "box_side", 8);
    let normal = page.alloc(0x90, 8);
    texture_record(&mut page, normal, "box_multi_n", 16);
    let hashes = page.alloc(12, 4);
    for (i, hash) in [0x1111_1111u32, 0x2222_2222, 0x3333_3333].into_iter().enumerate() {
        page.u32(hashes + i as u64 * 4, hash);
    }
    let tex_list = page.alloc(0x20, 8);
    for (i, tex) in [red, blue, normal].into_iter().enumerate() {
        page.u64(tex_list + i as u64 * 8, SYSTEM_BASE + tex);
    }
    page.u64(dict + 0x20, SYSTEM_BASE + hashes);
    page.u16(dict + 0x28, 3);
    page.u64(dict + 0x30, SYSTEM_BASE + tex_list);
    page.u16(dict + 0x38, 3);

    // Two shaders, each pointing at the texture record it draws with.
    let shader_name = page.str("default.sps");
    let body_name = page.str("box_multi");
    let side_name = page.str("box_side");
    // Each shader keeps its texture in a parameter array, as the real files do.
    let body_params = page.alloc(0x18, 8);
    page.u64(body_params, SYSTEM_BASE + red);
    page.u64(body_params + 8, SYSTEM_BASE + body_name);
    let body_shader = page.alloc(0x40, 8);
    page.u64(body_shader + 0x08, SYSTEM_BASE + shader_name);
    page.u64(body_shader + 0x10, SYSTEM_BASE + body_params);
    let side_params = page.alloc(0x18, 8);
    page.u64(side_params, SYSTEM_BASE + blue);
    page.u64(side_params + 8, SYSTEM_BASE + side_name);
    let side_shader = page.alloc(0x40, 8);
    page.u64(side_shader + 0x08, SYSTEM_BASE + shader_name);
    page.u64(side_shader + 0x10, SYSTEM_BASE + side_params);
    let shaders = page.alloc(0x10, 8);
    page.u64(shaders, SYSTEM_BASE + body_shader);
    page.u64(shaders + 8, SYSTEM_BASE + side_shader);
    let group = page.alloc(0x20, 8);
    page.u64(group + 0x08, SYSTEM_BASE + dict);
    page.u64(group + 0x10, SYSTEM_BASE + shaders);
    page.u16(group + 0x18, 2);
    page.u64(drawable + 0x10, SYSTEM_BASE + group);

    let body = tri_geometry(
        &mut page,
        0,
        [
            ([-2.0, -1.0, 0.0], [0.0, 0.0, 1.0], [0.0, 1.0]),
            ([0.0, -1.0, 0.0], [0.0, 0.0, 1.0], [1.0, 1.0]),
            ([-1.0, 1.0, 0.0], [0.0, 0.0, 1.0], [0.5, 0.0]),
        ],
    );
    let side = tri_geometry(
        &mut page,
        1,
        [
            ([0.0, -1.0, 0.0], [0.0, 0.0, 1.0], [0.0, 1.0]),
            ([2.0, -1.0, 0.0], [0.0, 0.0, 1.0], [1.0, 1.0]),
            ([1.0, 1.0, 0.0], [0.0, 0.0, 1.0], [0.5, 0.0]),
        ],
    );
    let geoms = page.alloc(0x18, 8);
    page.u64(geoms, SYSTEM_BASE + body);
    page.u64(geoms + 8, SYSTEM_BASE + side);
    page.u16(geoms + 0x10, 2);
    let model = page.alloc(0x18, 8);
    page.u64(model + 0x08, SYSTEM_BASE + geoms);
    page.u16(model + 0x10, 2);
    let models = page.alloc(0x10, 8);
    page.u64(models, SYSTEM_BASE + model);
    page.u16(models + 0x08, 1);
    let lod = page.alloc(0x10, 8);
    page.u64(lod, SYSTEM_BASE + models);
    page.u16(lod + 0x08, 1);
    page.u64(drawable + 0x50, SYSTEM_BASE + lod);

    // Three 4x4 DXT1 blocks: red, blue, grey.
    let mut graphics = Vec::new();
    for colour in [0xF800u16, 0x001F, 0x8410] {
        graphics.extend_from_slice(&colour.to_le_bytes());
        graphics.extend_from_slice(&colour.to_le_bytes());
        graphics.extend_from_slice(&0u32.to_le_bytes());
    }
    graphics.resize(0x2000, 0);
    wrap(165, &page, &graphics)
}

/// One triangle geometry, drawing with `material`.
fn tri_geometry(page: &mut Page, material: u32, vertices: [([f32; 3], [f32; 3], [f32; 2]); 3]) -> u64 {
    let mut data = Vec::new();
    for (p, n, uv) in vertices {
        for k in 0..3 {
            data.extend_from_slice(&p[k].to_le_bytes());
        }
        for k in 0..3 {
            data.extend_from_slice(&n[k].to_le_bytes());
        }
        for k in 0..2 {
            data.extend_from_slice(&uv[k].to_le_bytes());
        }
    }
    let vdata = page.alloc(data.len(), 16);
    page.raw(vdata, &data);
    let decl = page.alloc(0x10, 8);
    page.u32(decl, 1);
    page.u64(decl + 8, 0x466);
    let vb = page.alloc(0x38, 8);
    page.u16(vb + 0x08, 32);
    page.u32(vb + 0x18, 3);
    page.u64(vb + 0x20, SYSTEM_BASE + vdata);
    page.u64(vb + 0x30, SYSTEM_BASE + decl);
    let idx_data = page.alloc(6, 16);
    page.raw(idx_data, &[0, 0, 1, 0, 2, 0]);
    let ib = page.alloc(0x18, 8);
    page.u32(ib + 0x08, 3);
    page.u64(ib + 0x10, SYSTEM_BASE + idx_data);
    let geom = page.alloc(0x98, 8);
    page.u32(geom + 0x10, material);
    page.u64(geom + 0x18, SYSTEM_BASE + vb);
    page.u64(geom + 0x38, SYSTEM_BASE + ib);
    page.u32(geom + 0x58, 3);
    page.u32(geom + 0x5C, 1);
    page.u16(geom + 0x60, 3);
    page.u16(geom + 0x62, 3);
    geom
}

pub fn all() -> Vec<(&'static str, Vec<u8>)> {
    vec![
        ("model.ydr", ydr()),
        ("plain.ydr", ydr_plain()),
        ("multi.ydr", ydr_multi()),
        ("shared_tex.ytd", ytd_named("prop_lamp")),
        ("textures.ytd", ytd()),
        ("clips.ycd", ycd()),
        ("types.ytyp", ytyp_xml()),
        ("types_binary.ytyp", ytyp_binary()),
    ]
}

/// The type of a fixture file name, for readers that need it.
pub fn ty_of(name: &str) -> Option<AssetType> {
    AssetType::from_path(std::path::Path::new(name))
}
