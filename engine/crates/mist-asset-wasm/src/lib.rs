//! The asset engine, compiled to WebAssembly for the WebView build.
//!
//! The operations are the same ones the Windows binary runs: this crate only
//! supplies a [`Source`] that answers from bytes the host handed over, and a
//! small C ABI the host can call without any JavaScript binding tooling.
//!
//! One file is held at a time. The host sets it, then asks a question about it,
//! which is exactly the pattern the app already uses per request.

use mist_asset_core::ops::{self, Source};
use serde_json::{json, Value};
use std::cell::RefCell;

thread_local! {
    static FILE: RefCell<Vec<u8>> = const { RefCell::new(Vec::new()) };
}

/// Answers from the file the host loaded, whatever path is asked for.
struct Loaded;

impl Source for Loaded {
    fn read(&self, _path: &str) -> Result<Vec<u8>, String> {
        FILE.with(|file| {
            let bytes = file.borrow();
            if bytes.is_empty() {
                Err("no file has been loaded".to_owned())
            } else {
                Ok(bytes.clone())
            }
        })
    }
}

/// Reserve `len` bytes the host can write into.
#[no_mangle]
pub extern "C" fn mist_alloc(len: usize) -> *mut u8 {
    let mut buffer = Vec::<u8>::with_capacity(len);
    let pointer = buffer.as_mut_ptr();
    std::mem::forget(buffer);
    pointer
}

/// Load the bytes of the file the next question is about.
///
/// # Safety
/// `pointer` must come from [`mist_alloc`] with the same `len`.
#[no_mangle]
pub unsafe extern "C" fn mist_set_file(pointer: *const u8, len: usize) {
    let bytes = std::slice::from_raw_parts(pointer, len).to_vec();
    FILE.with(|file| *file.borrow_mut() = bytes);
}

/// Run one request and answer with a length-prefixed JSON string.
///
/// The first four bytes of the returned buffer are the length in little endian,
/// the rest is UTF-8 JSON. The host owns the buffer.
///
/// # Safety
/// `pointer` must come from [`mist_alloc`] with the same `len`.
#[no_mangle]
pub unsafe extern "C" fn mist_op(pointer: *const u8, len: usize) -> *mut u8 {
    let request: Value = serde_json::from_slice(std::slice::from_raw_parts(pointer, len))
        .unwrap_or(Value::Null);
    let answer = match request.as_object() {
        Some(map) => match ops::handle(&Loaded, map) {
            Ok(result) => json!({ "ok": true, "result": result }),
            Err(error) => json!({ "ok": false, "error": error }),
        },
        None => json!({ "ok": false, "error": "request must be a JSON object" }),
    };
    let text = answer.to_string();
    let mut out = Vec::with_capacity(text.len() + 4);
    out.extend_from_slice(&(text.len() as u32).to_le_bytes());
    out.extend_from_slice(text.as_bytes());
    let out_pointer = out.as_mut_ptr();
    std::mem::forget(out);
    out_pointer
}
