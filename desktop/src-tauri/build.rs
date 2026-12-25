/// Listed here, a command is only for the windows named in `capabilities/`,
/// and never for a page embedded in one of them.
const COMMANDS: &[&str] = &[
    "store_load_boards",
    "store_put_boards",
    "store_delete_board",
    "store_load_scene",
    "store_write_elements",
    "store_delete_elements",
    "store_texts",
    "store_file_ids",
    "store_list_versions",
    "store_put_version",
    "store_delete_versions",
    "store_kv_get",
    "store_kv_set",
    "store_files_get",
    "store_files_put",
    "store_files_list",
    "store_files_delete",
    "take_opened",
    "save_file",
    "pick_files",
    "open_external",
    "new_window",
    "print_window",
    "set_theme",
    "update_menu",
    "google_sign_in",
    "cancel_google_sign_in",
    "flushed",
    "startup_mark",
];

fn main() {
    let manifest = tauri_build::AppManifest::new().commands(COMMANDS);
    tauri_build::try_build(tauri_build::Attributes::new().app_manifest(manifest))
        .expect("the configuration of the app can be built");
}
