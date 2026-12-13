//! Texture pixels: the block formats GTA V stores (BC1/DXT1, BC2/DXT3,
//! BC3/DXT5, BC4/ATI1, BC5/ATI2) and the uncompressed `D3DFORMAT`s decoded to
//! RGBA8, plus a PNG encoder for the glTF export.
//!
//! Every decoder takes the smallest mip level's bytes and the size the file
//! declares, and returns exactly `width * height * 4` bytes or `None` when the
//! data is short. All of it is plain integer arithmetic, tested against blocks
//! whose colours are known by hand (see `tests.rs`).

/// Why a texture's pixels could not be decoded.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum PixelError {
    /// The format is known to exist but has no decoder here (BC7, float formats).
    Unsupported(String),
    /// The stored data is shorter than the size and format require.
    Short { need: usize, got: usize },
}

impl std::fmt::Display for PixelError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::Unsupported(n) => write!(f, "no decoder for {n}"),
            Self::Short { need, got } => write!(f, "pixels are short: {got} of {need} bytes"),
        }
    }
}

/// An RGBA8 image, top row first.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Image {
    pub width: u32,
    pub height: u32,
    pub rgba: Vec<u8>,
}

/// Bytes a mip level of `w` x `h` takes in `format`, when the format is known.
pub fn stored_bytes(format: &str, w: u32, h: u32) -> Option<usize> {
    let n = w as usize * h as usize;
    Some(match format {
        "DXT1" | "BC1" | "ATI1" | "BC4" => (w as usize).div_ceil(4) * (h as usize).div_ceil(4) * 8,
        "DXT3" | "BC2" | "DXT5" | "BC3" | "ATI2" | "BC5" => (w as usize).div_ceil(4) * (h as usize).div_ceil(4) * 16,
        "A8R8G8B8" | "X8R8G8B8" | "A8B8G8R8" | "X8B8G8R8" => n * 4,
        "R8G8B8" => n * 3,
        "A8" | "L8" => n,
        "A8L8" => n * 2,
        "R5G6B5" | "X1R5G5B5" | "A1R5G5B5" | "A4R4G4B4" => n * 2,
        _ => return None,
    })
}

fn rgb565(c: u16) -> [u8; 3] {
    let r = ((c >> 11) & 0x1f) as u32;
    let g = ((c >> 5) & 0x3f) as u32;
    let b = (c & 0x1f) as u32;
    [((r * 255 + 15) / 31) as u8, ((g * 255 + 31) / 63) as u8, ((b * 255 + 15) / 31) as u8]
}

fn expand4(v: u8) -> u8 {
    (v << 4) | v
}

/// The four colours of a BC1 colour block, or three plus transparent when
/// `c0 <= c1` (the 1-bit alpha mode).
fn bc1_colors(block: &[u8]) -> ([[u8; 4]; 4], bool) {
    let c0 = u16::from_le_bytes([block[0], block[1]]);
    let c1 = u16::from_le_bytes([block[2], block[3]]);
    let a = rgb565(c0);
    let b = rgb565(c1);
    let mut out = [[0u8; 4]; 4];
    out[0] = [a[0], a[1], a[2], 255];
    out[1] = [b[0], b[1], b[2], 255];
    let punch = c0 <= c1;
    if punch {
        out[2] = [
            ((u16::from(a[0]) + u16::from(b[0])) / 2) as u8,
            ((u16::from(a[1]) + u16::from(b[1])) / 2) as u8,
            ((u16::from(a[2]) + u16::from(b[2])) / 2) as u8,
            255,
        ];
        out[3] = [0, 0, 0, 0];
    } else {
        for (i, slot) in [2usize, 3].into_iter().enumerate() {
            let w1 = if i == 0 { 2u16 } else { 1 };
            let w2 = if i == 0 { 1u16 } else { 2 };
            for k in 0..3 {
                out[slot][k] = ((w1 * u16::from(a[k]) + w2 * u16::from(b[k])) / 3) as u8;
            }
            out[slot][3] = 255;
        }
    }
    (out, punch)
}

fn put_block(img: &mut Image, w: u32, h: u32, x: u32, y: u32, texel: impl Fn(usize) -> [u8; 4]) {
    for py in 0..4u32 {
        for px in 0..4u32 {
            let (tx, ty) = (x + px, y + py);
            if tx >= w || ty >= h {
                continue;
            }
            let i = (ty as usize * w as usize + tx as usize) * 4;
            img.rgba[i..i + 4].copy_from_slice(&texel((py * 4 + px) as usize));
        }
    }
}

fn decode_bc1(data: &[u8], w: u32, h: u32) -> Image {
    let mut img = Image { width: w, height: h, rgba: vec![0; w as usize * h as usize * 4] };
    let bw = (w as usize).div_ceil(4);
    let bh = (h as usize).div_ceil(4);
    for by in 0..bh {
        for bx in 0..bw {
            let at = (by * bw + bx) * 8;
            let block = &data[at..at + 8];
            let (colors, _) = bc1_colors(block);
            let bits = u32::from_le_bytes([block[4], block[5], block[6], block[7]]);
            put_block(&mut img, w, h, bx as u32 * 4, by as u32 * 4, |i| colors[((bits >> (2 * i)) & 3) as usize]);
        }
    }
    img
}

fn decode_bc2(data: &[u8], w: u32, h: u32) -> Image {
    let mut img = Image { width: w, height: h, rgba: vec![0; w as usize * h as usize * 4] };
    let bw = (w as usize).div_ceil(4);
    let bh = (h as usize).div_ceil(4);
    for by in 0..bh {
        for bx in 0..bw {
            let at = (by * bw + bx) * 16;
            let block = &data[at..at + 16];
            let (colors, _) = bc1_colors(&block[8..16]);
            let bits = u32::from_le_bytes([block[12], block[13], block[14], block[15]]);
            let alpha = u64::from_le_bytes(block[0..8].try_into().unwrap_or([0; 8]));
            put_block(&mut img, w, h, bx as u32 * 4, by as u32 * 4, |i| {
                let mut c = colors[((bits >> (2 * i)) & 3) as usize];
                c[3] = expand4(((alpha >> (4 * i)) & 0xf) as u8);
                c
            });
        }
    }
    img
}

/// The eight alpha values of a BC3 alpha block or a BC4 block.
fn eight(values: &[u8; 8]) -> [u8; 8] {
    let (a0, a1) = (i32::from(values[0]), i32::from(values[1]));
    let mut out = [0u8; 8];
    out[0] = a0 as u8;
    out[1] = a1 as u8;
    if a0 > a1 {
        for i in 1..7 {
            out[i + 1] = ((a0 * (7 - i as i32) + a1 * i as i32) / 7) as u8;
        }
    } else {
        for i in 1..5 {
            out[i + 1] = ((a0 * (5 - i as i32) + a1 * i as i32) / 5) as u8;
        }
        out[6] = 0;
        out[7] = 255;
    }
    out
}

fn alpha_indices(values: &[u8; 8]) -> u64 {
    let mut bits = 0u64;
    for (i, byte) in values[2..8].iter().enumerate() {
        bits |= u64::from(*byte) << (8 * i);
    }
    bits
}

fn decode_bc3(data: &[u8], w: u32, h: u32) -> Image {
    let mut img = Image { width: w, height: h, rgba: vec![0; w as usize * h as usize * 4] };
    let bw = (w as usize).div_ceil(4);
    let bh = (h as usize).div_ceil(4);
    for by in 0..bh {
        for bx in 0..bw {
            let at = (by * bw + bx) * 16;
            let block = &data[at..at + 16];
            let alphas: [u8; 8] = block[0..8].try_into().unwrap_or([0; 8]);
            let values = eight(&alphas);
            let abits = alpha_indices(&alphas);
            let (colors, _) = bc1_colors(&block[8..16]);
            let bits = u32::from_le_bytes([block[12], block[13], block[14], block[15]]);
            put_block(&mut img, w, h, bx as u32 * 4, by as u32 * 4, |i| {
                let mut c = colors[((bits >> (2 * i)) & 3) as usize];
                c[3] = values[((abits >> (3 * i)) & 7) as usize];
                c
            });
        }
    }
    img
}

/// One BC4 channel: the red bytes of a block format texture.
fn decode_bc4(data: &[u8], w: u32, h: u32) -> Vec<u8> {
    let mut out = vec![0u8; w as usize * h as usize];
    let bw = (w as usize).div_ceil(4);
    let bh = (h as usize).div_ceil(4);
    for by in 0..bh {
        for bx in 0..bw {
            let at = (by * bw + bx) * 8;
            let block: [u8; 8] = data[at..at + 8].try_into().unwrap_or([0; 8]);
            let values = eight(&block);
            let bits = alpha_indices(&block);
            for py in 0..4u32 {
                for px in 0..4u32 {
                    let (tx, ty) = (bx as u32 * 4 + px, by as u32 * 4 + py);
                    if tx >= w || ty >= h {
                        continue;
                    }
                    let i = (py * 4 + px) as usize;
                    out[ty as usize * w as usize + tx as usize] = values[((bits >> (3 * i)) & 7) as usize];
                }
            }
        }
    }
    out
}

/// Decodes `data` (one mip level) of `format` at `w` x `h` into RGBA8.
pub fn decode(format: &str, w: u32, h: u32, data: &[u8]) -> Result<Image, PixelError> {
    let need = stored_bytes(format, w, h).ok_or_else(|| PixelError::Unsupported(format.to_string()))?;
    if data.len() < need {
        return Err(PixelError::Short { need, got: data.len() });
    }
    let data = &data[..need];
    let image = |rgba: Vec<u8>| Image { width: w, height: h, rgba };
    let n = w as usize * h as usize;
    Ok(match format {
        "DXT1" | "BC1" => decode_bc1(data, w, h),
        "DXT3" | "BC2" => decode_bc2(data, w, h),
        "DXT5" | "BC3" => decode_bc3(data, w, h),
        "ATI1" | "BC4" => {
            let r = decode_bc4(data, w, h);
            image(r.iter().flat_map(|&v| [v, v, v, 255]).collect())
        }
        "ATI2" | "BC5" => {
            let r = decode_bc4(data, w, h);
            let g = decode_bc4(&data[(w as usize).div_ceil(4) * (h as usize).div_ceil(4) * 8..], w, h);
            image((0..n).flat_map(|i| [r[i], g[i], 0, 255]).collect())
        }
        "A8R8G8B8" => image(data.chunks_exact(4).take(n).flat_map(|p| [p[2], p[1], p[0], p[3]]).collect()),
        "X8R8G8B8" => image(data.chunks_exact(4).take(n).flat_map(|p| [p[2], p[1], p[0], 255]).collect()),
        "A8B8G8R8" => image(data.chunks_exact(4).take(n).flat_map(|p| [p[0], p[1], p[2], p[3]]).collect()),
        "X8B8G8R8" => image(data.chunks_exact(4).take(n).flat_map(|p| [p[0], p[1], p[2], 255]).collect()),
        "R8G8B8" => image(data.chunks_exact(3).take(n).flat_map(|p| [p[0], p[1], p[2], 255]).collect()),
        "A8" | "L8" => image(data.iter().take(n).flat_map(|&v| [v, v, v, 255]).collect()),
        "A8L8" => image(data.chunks_exact(2).take(n).flat_map(|p| [p[0], p[0], p[0], p[1]]).collect()),
        "R5G6B5" => image(data.chunks_exact(2).take(n).flat_map(|p| {
            let c = rgb565(u16::from_le_bytes([p[0], p[1]]));
            [c[0], c[1], c[2], 255]
        }).collect()),
        "X1R5G5B5" | "A1R5G5B5" => image(data.chunks_exact(2).take(n).flat_map(|p| {
            let v = u16::from_le_bytes([p[0], p[1]]);
            let (r, g, b) = (((v >> 10) & 0x1f) as u32, ((v >> 5) & 0x1f) as u32, (v & 0x1f) as u32);
            let a = if format == "A1R5G5B5" { if v & 0x8000 == 0 { 0 } else { 255 } } else { 255 };
            [((r * 255 + 15) / 31) as u8, ((g * 255 + 15) / 31) as u8, ((b * 255 + 15) / 31) as u8, a]
        }).collect()),
        "A4R4G4B4" => image(data.chunks_exact(2).take(n).flat_map(|p| {
            let v = u16::from_le_bytes([p[0], p[1]]);
            [expand4(((v >> 8) & 0xf) as u8), expand4(((v >> 4) & 0xf) as u8), expand4((v & 0xf) as u8), expand4(((v >> 12) & 0xf) as u8)]
        }).collect()),
        other => return Err(PixelError::Unsupported(other.to_string())),
    })
}

// ---- PNG ---------------------------------------------------------------------

fn crc32(bytes: &[u8]) -> u32 {
    let mut table = [0u32; 256];
    for (i, slot) in table.iter_mut().enumerate() {
        let mut c = i as u32;
        for _ in 0..8 {
            c = if c & 1 != 0 { 0xEDB8_8320 ^ (c >> 1) } else { c >> 1 };
        }
        *slot = c;
    }
    let mut c = 0xFFFF_FFFFu32;
    for b in bytes {
        c = table[((c ^ u32::from(*b)) & 0xff) as usize] ^ (c >> 8);
    }
    c ^ 0xFFFF_FFFF
}

fn chunk(out: &mut Vec<u8>, kind: &[u8; 4], data: &[u8]) {
    out.extend_from_slice(&(data.len() as u32).to_be_bytes());
    let start = out.len();
    out.extend_from_slice(kind);
    out.extend_from_slice(data);
    let crc = crc32(&out[start..]);
    out.extend_from_slice(&crc.to_be_bytes());
}

/// Encodes an RGBA8 image as a PNG (8-bit, colour type 6, no interlacing).
pub fn png(image: &Image) -> Vec<u8> {
    let (w, h) = (image.width, image.height);
    let mut raw = Vec::with_capacity((w as usize * 4 + 1) * h as usize);
    for y in 0..h as usize {
        raw.push(0);
        let row = y * w as usize * 4;
        raw.extend_from_slice(&image.rgba[row..row + w as usize * 4]);
    }
    let mut out = vec![0x89, b'P', b'N', b'G', 0x0d, 0x0a, 0x1a, 0x0a];
    let mut ihdr = Vec::new();
    ihdr.extend_from_slice(&w.to_be_bytes());
    ihdr.extend_from_slice(&h.to_be_bytes());
    ihdr.extend_from_slice(&[8, 6, 0, 0, 0]);
    chunk(&mut out, b"IHDR", &ihdr);
    chunk(&mut out, b"IDAT", &miniz_oxide::deflate::compress_to_vec_zlib(&raw, 8));
    chunk(&mut out, b"IEND", &[]);
    out
}
