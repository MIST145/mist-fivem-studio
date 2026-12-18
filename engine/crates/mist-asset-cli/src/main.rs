//! The asset engine's front end: one JSON request per line on stdin, one JSON
//! answer per line on stdout. The desktop app spawns this binary and keeps it
//! open, so a 40 MB texture dictionary is inflated once per request, not once
//! per click, and no parse ever runs on the UI thread.
//!
//! Request:  {"id": 1, "op": "info", "path": "...", "drawable": 0, "lod": 0}
//! Answer:   {"id": 1, "ok": true, "result": {...}}
//!           {"id": 1, "ok": false, "error": "why"}

use mist_asset_core::ops::{self, Source};
use serde_json::{json, Value};
use std::io::{BufRead, Write};

/// Files on this machine, read from the path the app passes in.
struct Files;

impl Source for Files {
    fn read(&self, path: &str) -> Result<Vec<u8>, String> {
        std::fs::read(path).map_err(|e| format!("{path}: {e}"))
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
            Some(map) => match ops::handle(&Files, map) {
                Ok(result) => json!({ "id": id, "ok": true, "result": result }),
                Err(error) => json!({ "id": id, "ok": false, "error": error }),
            },
            None => json!({ "id": id, "ok": false, "error": "request must be a JSON object" }),
        };
        let _ = writeln!(out, "{answer}");
        let _ = out.flush();
    }
}
