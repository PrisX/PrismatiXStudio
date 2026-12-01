fn main() {
    // CI sets this for a macOS app it signed and notarized, which may then
    // replace itself (src/update.rs).
    println!("cargo:rerun-if-env-changed=PRISMATIX_MACOS_SELF_UPDATE");
    tauri_build::build()
}
