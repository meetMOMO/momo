fn main() {
    // Without this list every page in the app could call every command.
    let commands = tauri_build::AppManifest::new().commands(&[
        "solid",
        "grab",
        "open_chat",
        "menu",
        "current_server",
        "use_server",
        "try_again",
    ]);
    tauri_build::try_build(tauri_build::Attributes::new().app_manifest(commands))
        .expect("the command permissions");
}
