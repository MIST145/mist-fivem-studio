//! The engine's line protocol, end to end: the real binary, real files, real
//! answers. A request the app can send and an answer it must understand.

use serde_json::{json, Value};
use std::io::{BufRead, BufReader, Write};
use std::process::{Command, Stdio};

struct Engine {
    child: std::process::Child,
    stdin: std::process::ChildStdin,
    out: BufReader<std::process::ChildStdout>,
    id: u64,
}

impl Engine {
    fn start() -> Self {
        let mut child = Command::new(env!("CARGO_BIN_EXE_mist-asset-engine"))
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::inherit())
            .spawn()
            .expect("start the engine");
        let stdin = child.stdin.take().unwrap();
        let out = BufReader::new(child.stdout.take().unwrap());
        Self { child, stdin, out, id: 0 }
    }

    fn ask(&mut self, mut request: Value) -> Value {
        self.id += 1;
        request["id"] = json!(self.id);
        writeln!(self.stdin, "{request}").unwrap();
        self.stdin.flush().unwrap();
        let mut line = String::new();
        self.out.read_line(&mut line).unwrap();
        let answer: Value = serde_json::from_str(&line).expect("an answer is one JSON line");
        assert_eq!(answer["id"], json!(self.id));
        answer
    }
}

impl Drop for Engine {
    fn drop(&mut self) {
        let _ = self.child.kill();
        let _ = self.child.wait();
    }
}

fn fixtures() -> std::path::PathBuf {
    let dir = std::env::temp_dir().join(format!("mist-fixtures-{}", std::process::id()));
    std::fs::create_dir_all(&dir).unwrap();
    for (name, bytes) in mist_asset_core::fixtures::all() {
        std::fs::write(dir.join(name), bytes).unwrap();
    }
    dir
}

#[test]
fn engine_answers_every_op() {
    let dir = fixtures();
    let mut engine = Engine::start();

    let ping = engine.ask(json!({ "op": "ping" }));
    assert_eq!(ping["ok"], true);
    assert_eq!(ping["result"]["engine"], "mist-asset-engine");

    let info = engine.ask(json!({ "op": "info", "path": dir.join("model.ydr").to_str().unwrap() }));
    assert_eq!(info["ok"], true, "{info}");
    assert_eq!(info["result"]["kind"], "model");
    assert_eq!(info["result"]["drawables"][0]["name"], "fixture_model");
    assert_eq!(info["result"]["drawables"][0]["lods"][0]["triangles"], 1);
    assert_eq!(info["result"]["drawables"][0]["textures"][0]["name"], "fixture_texture");
    assert_eq!(info["result"]["drawables"][0]["textures"][0]["format"], "DXT1");

    let mesh = engine.ask(json!({ "op": "mesh", "path": dir.join("model.ydr").to_str().unwrap() }));
    assert_eq!(mesh["ok"], true, "{mesh}");
    assert_eq!(mesh["result"]["layout"], "position+normal+uv");
    assert_eq!(mesh["result"]["triangles"], 1);
    assert_eq!(mesh["result"]["vertices"], 3);
    assert_eq!(mesh["result"]["bounds"]["min"], json!([-1.0, -1.0, 0.0]));

    let texture = engine.ask(json!({ "op": "texture", "path": dir.join("textures.ytd").to_str().unwrap() }));
    assert_eq!(texture["ok"], true, "{texture}");
    assert_eq!(texture["result"]["width"], 4);
    assert_eq!(texture["result"]["format"], "DXT1");
    assert!(texture["result"]["rgba"].as_str().unwrap().len() > 20);

    let clips = engine.ask(json!({ "op": "info", "path": dir.join("clips.ycd").to_str().unwrap() }));
    assert_eq!(clips["ok"], true, "{clips}");
    assert_eq!(clips["result"]["kind"], "clips");
    assert_eq!(clips["result"]["clips"][0]["name"], "fixture");
    assert_eq!(clips["result"]["clips"][0]["seconds"], 2.0);

    let out = dir.join("export.glb");
    let glb = engine.ask(json!({
        "op": "glb",
        "path": dir.join("model.ydr").to_str().unwrap(),
        "out": out.to_str().unwrap(),
    }));
    assert_eq!(glb["ok"], true, "{glb}");
    assert_eq!(glb["result"]["triangles"], 1);
    assert_eq!(glb["result"]["textures"], 1);
    let bytes = std::fs::read(&out).unwrap();
    assert_eq!(&bytes[..4], b"glTF");
    assert_eq!(bytes.len() as u64, glb["result"]["bytes"].as_u64().unwrap());

    // A path that does not exist is an error, not a crash.
    let missing = engine.ask(json!({ "op": "info", "path": dir.join("nope.ydr").to_str().unwrap() }));
    assert_eq!(missing["ok"], false);
    assert!(missing["error"].as_str().unwrap().contains("nope.ydr"));

    // An unknown op is answered, and the engine keeps working.
    let unknown = engine.ask(json!({ "op": "nonsense" }));
    assert_eq!(unknown["ok"], false);
    let again = engine.ask(json!({ "op": "ping" }));
    assert_eq!(again["ok"], true);

    std::fs::remove_dir_all(&dir).ok();
}
