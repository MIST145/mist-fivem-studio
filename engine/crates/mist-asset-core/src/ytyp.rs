//! Map types (`.ytyp`): the archetypes a prop is made of, and the texture
//! dictionary each one names.
//!
//! Two forms are read, because both are in the wild:
//!
//! - the **XML meta** FiveM loads. Checked against real resources: the two
//!   public `.ytyp` files fetched while building this (npwd_props,
//!   don-emsprops) are both XML metas, not binaries.
//! - the **binary** `RSC7` form the game archives hold. The layout is written
//!   from the field order the XML mirrors, and every archetype is validated
//!   before it is believed: a wrong offset puts a pointer where a string should
//!   be, so the whole file is rejected rather than shown as facts.

use crate::{AssetType, SYSTEM_BASE, open};

const MAX_ARCHETYPES: usize = 65_536;
const MAX_STRING: usize = 512;

/// One archetype: the game's name for a prop, and what it is made of.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Archetype {
    /// The archetype name scripts use (`prop_bench_01a`).
    pub name: String,
    /// The `.ytd` the prop's materials draw from, when it names one.
    pub texture_dictionary: Option<String>,
    /// The `.ycd` its clips come from.
    pub clip_dictionary: Option<String>,
    /// The `.ydd` holding the drawable, for props streamed in a dictionary.
    pub drawable_dictionary: Option<String>,
    pub physics_dictionary: Option<String>,
    /// The `.ydr` (or the drawable inside `drawable_dictionary`).
    pub asset_name: Option<String>,
    /// `drawable`, `fragment`, `clash`, ... as the file spells it.
    pub asset_type: String,
    pub flags: Option<u32>,
    pub lod_distance: Option<f32>,
    pub bounds: Option<([f32; 3], [f32; 3])>,
}

/// A map types file: its name and its archetypes.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Types {
    pub name: Option<String>,
    pub archetypes: Vec<Archetype>,
}

impl Types {
    pub fn archetype(&self, name: &str) -> Option<&Archetype> {
        self.archetypes.iter().find(|a| a.name.eq_ignore_ascii_case(name))
    }
}

/// Reads a `.ytyp` in either form. `None` when neither form is recognised.
pub fn read(bytes: &[u8]) -> Option<Types> {
    if is_xml(bytes) { xml(bytes) } else { binary(bytes) }
}

/// True for the XML meta, which may start with a BOM and a declaration.
pub fn is_xml(bytes: &[u8]) -> bool {
    let text = bytes.strip_prefix(&[0xEF, 0xBB, 0xBF]).unwrap_or(bytes);
    let text = text.iter().position(|b| !b.is_ascii_whitespace()).map_or(text, |i| &text[i..]);
    text.starts_with(b"<?xml") || text.starts_with(b"<CMapTypes") || text.starts_with(b"<")
}

// ---- the XML meta -------------------------------------------------------------

fn xml(bytes: &[u8]) -> Option<Types> {
    let text = String::from_utf8_lossy(bytes.strip_prefix(&[0xEF, 0xBB, 0xBF]).unwrap_or(bytes));
    let body = between(&text, "<archetypes>", "</archetypes>").unwrap_or("");
    let mut archetypes = Vec::new();
    for item in items(body) {
        let name = tag_text(item, "name").unwrap_or_default();
        if name.is_empty() {
            continue;
        }
        archetypes.push(Archetype {
            name,
            texture_dictionary: tag_text(item, "textureDictionary"),
            clip_dictionary: tag_text(item, "clipDictionary"),
            drawable_dictionary: tag_text(item, "drawableDictionary"),
            physics_dictionary: tag_text(item, "physicsDictionary"),
            asset_name: tag_text(item, "assetName"),
            asset_type: tag_text(item, "assetType").map_or_else(|| "drawable".into(), |t| asset_type_name(&t)),
            flags: tag_attr(item, "flags", "value").and_then(|v| v.parse().ok()),
            lod_distance: tag_attr(item, "lodDist", "value").and_then(|v| v.parse().ok()),
            bounds: bounds_of(item),
        });
    }
    if archetypes.is_empty() {
        return None;
    }
    // The file's own name sits after the archetypes, so it cannot be confused
    // with an archetype's name.
    let tail = between(&text, "</archetypes>", "</CMapTypes>").unwrap_or("");
    Some(Types { name: tag_text(tail, "name"), archetypes })
}

/// The `<Item>` blocks of a list, at any depth the extensions may nest them.
fn items(body: &str) -> Vec<&str> {
    let mut out = Vec::new();
    let mut depth = 0usize;
    let mut start = 0usize;
    let mut at = 0usize;
    while let Some(found) = body[at..].find('<') {
        let open_at = at + found;
        let rest = &body[open_at..];
        if rest.starts_with("<Item") && rest.as_bytes().get(5).is_some_and(|b| *b == b' ' || *b == b'>') {
            if depth == 0 {
                start = open_at;
            }
            depth += 1;
            at = open_at + 5;
        } else if rest.starts_with("</Item>") {
            if depth == 1 {
                out.push(&body[start..open_at]);
            }
            depth = depth.saturating_sub(1);
            at = open_at + 7;
        } else {
            at = open_at + 1;
        }
    }
    out
}

fn between<'a>(text: &'a str, open: &str, close: &str) -> Option<&'a str> {
    let start = text.find(open)? + open.len();
    let end = text[start..].find(close)? + start;
    Some(&text[start..end])
}

/// The text of `<tag>value</tag>`; `None` for `<tag/>` or a missing tag.
fn tag_text(block: &str, tag: &str) -> Option<String> {
    let open = format!("<{tag}>");
    let close = format!("</{tag}>");
    let start = block.find(&open)? + open.len();
    let end = block[start..].find(&close)? + start;
    let value = block[start..end].trim();
    if value.is_empty() { None } else { Some(value.to_string()) }
}

/// `value="..."` on a self-closing `<tag ... />`.
fn tag_attr(block: &str, tag: &str, attr: &str) -> Option<String> {
    let start = block.find(&format!("<{tag}"))?;
    let end = block[start..].find("/>")? + start;
    let element = &block[start..end];
    let key = format!("{attr}=\"");
    let value_start = element.find(&key)? + key.len();
    let value_end = element[value_start..].find('"')? + value_start;
    Some(element[value_start..value_end].trim().to_string())
}

fn bounds_of(item: &str) -> Option<([f32; 3], [f32; 3])> {
    let vector = |tag: &str| {
        let start = item.find(&format!("<{tag}"))?;
        let end = item[start..].find("/>")? + start;
        let element = &item[start..end];
        let axis = |name: &str| -> Option<f32> {
            let key = format!("{name}=\"");
            let from = element.find(&key)? + key.len();
            let to = element[from..].find('"')? + from;
            element[from..to].trim().parse().ok()
        };
        Some([axis("x")?, axis("y")?, axis("z")?])
    };
    Some((vector("bbMin")?, vector("bbMax")?))
}

/// `ASSET_TYPE_DRAWABLE` -> `drawable`; a number is kept as it is.
fn asset_type_name(value: &str) -> String {
    let lower = value.trim().to_ascii_lowercase();
    lower.strip_prefix("asset_type_").map_or(lower.clone(), |rest| rest.to_string())
}

// ---- the binary resource ------------------------------------------------------

fn binary(bytes: &[u8]) -> Option<Types> {
    let r = open(bytes, AssetType::Ytyp).ok()?;
    let base = SYSTEM_BASE;
    // CMapTypes: extensions +0x00, archetypes +0x10, name +0x20.
    let list = r.u64(base + 0x10)?;
    let count = usize::from(r.u16(list + 0x08)?);
    if count == 0 || count > MAX_ARCHETYPES {
        return None;
    }
    let mut archetypes = Vec::with_capacity(count);
    for i in 0..count as u64 {
        let at = r.u64(list + i * 8)?;
        archetypes.push(binary_archetype(&r, at)?);
    }
    // A shifted layout still lands on pointers; a whole file of readable names
    // with sane asset types does not happen by accident.
    if archetypes.iter().all(|a| a.name.is_empty()) {
        return None;
    }
    // +0x20 holds a pointer, so the string is at what it points to.
    let name = r
        .u64(base + 0x20)
        .and_then(|pointer| if pointer == 0 { None } else { r.c_str(pointer, MAX_STRING) })
        .map(|s| s.to_string())
        .filter(|s| !s.is_empty());
    Some(Types { name, archetypes })
}

fn binary_archetype(r: &crate::Resource, at: u64) -> Option<Archetype> {
    // CBaseArchetypeDef (0x50 bytes) then the typed part:
    // 0x00 lodDist, 0x04 flags, 0x10 bbMin, 0x1C bbMax, 0x40 name,
    // 0x48 textureDictionary, 0x50 clipDictionary, 0x58 drawableDictionary,
    // 0x60 physicsDictionary, 0x68 assetType, 0x70 assetName.
    let string = |offset: u64| -> Option<String> {
        let pointer = r.u64(at + offset)?;
        if pointer == 0 {
            return None;
        }
        let value = r.c_str(pointer, MAX_STRING)?.to_string();
        if value.is_empty() || value.len() > MAX_STRING || !value.chars().all(|c| c.is_ascii_graphic() || c == ' ') {
            return None;
        }
        Some(value)
    };
    let name = string(0x40)?;
    let asset_type = r.u32(at + 0x68)?;
    if asset_type > 12 {
        return None;
    }
    let vector = |offset: u64| Some([r.f32(at + offset)?, r.f32(at + offset + 4)?, r.f32(at + offset + 8)?]);
    Some(Archetype {
        name,
        texture_dictionary: string(0x48),
        clip_dictionary: string(0x50),
        drawable_dictionary: string(0x58),
        physics_dictionary: string(0x60),
        asset_name: string(0x70),
        asset_type: asset_type.to_string(),
        flags: r.u32(at + 0x04),
        lod_distance: r.f32(at + 0x00),
        bounds: Some((vector(0x10)?, vector(0x1C)?)),
    })
}
