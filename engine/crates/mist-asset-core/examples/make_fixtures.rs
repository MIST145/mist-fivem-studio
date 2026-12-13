//! Writes the development fixtures into a folder:
//! cargo run -p mist-asset-core --features fixtures --example make_fixtures -- <folder>

fn main() {
    let dir = std::env::args().nth(1).unwrap_or_else(|| "fixtures".into());
    std::fs::create_dir_all(&dir).expect("create the fixture folder");
    for (name, bytes) in mist_asset_core::fixtures::all() {
        let path = std::path::Path::new(&dir).join(name);
        std::fs::write(&path, &bytes).expect("write a fixture");
        println!("{} {} bytes", path.display(), bytes.len());
    }
}
