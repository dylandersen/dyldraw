//! What the page can ask for, apart from `store_*`, which goes to `db.rs`.
//! Every command is also listed in `build.rs`.

use percent_encoding::percent_decode_str;

use tauri::{
    AppHandle, State, WebviewWindow,
    ipc::{InvokeBody, Request},
};

use crate::{
    App,
    files::{self, Inbox, Opened, PickedFile},
    links, menu,
    menu::{AppMenu, MenuState},
    signin::{Listener, PATIENCE, SignIn, Tokens},
    theme::Theme,
    trace, webview,
    windows::{self, Windows},
};

// `async`: reads files, which the main thread shouldn't wait for
#[tauri::command(async)]
pub fn take_opened(app: AppHandle, window: WebviewWindow, inbox: State<Inbox>) -> Opened {
    let (opened, failed) = inbox.take();
    files::report(&app, window, failed);
    opened
}

#[tauri::command]
pub async fn save_file(window: WebviewWindow, request: Request<'_>) -> Result<bool, String> {
    let name = request
        .headers()
        .get("x-name")
        .and_then(|name| name.to_str().ok())
        .map(|name| percent_decode_str(name).decode_utf8_lossy().into_owned())
        .ok_or("The file needs a name")?;
    let InvokeBody::Raw(bytes) = request.body() else {
        return Err("Expected the bytes of the file".to_owned());
    };
    files::save(window, files::clean_name(&name), bytes.clone()).await
}

#[tauri::command]
pub async fn pick_files(
    window: WebviewWindow,
    extensions: Vec<String>,
    multiple: bool,
    description: Option<String>,
) -> Result<Vec<PickedFile>, String> {
    files::pick(
        window,
        extensions,
        multiple,
        description.unwrap_or_default(),
    )
    .await
}

#[tauri::command]
pub fn open_external(url: String) -> Result<(), String> {
    links::open(&url)
}

#[tauri::command]
pub fn new_window(app: AppHandle, board_id: Option<String>) {
    windows::open_another(&app, board_id.as_deref());
}

#[tauri::command]
pub fn print_window(window: WebviewWindow, landscape: Option<bool>) -> Result<(), String> {
    window
        .with_webview(move |platform| webview::print(&platform, landscape.unwrap_or(false)))
        .map_err(|error| error.to_string())
}

#[tauri::command]
pub fn set_theme(app: AppHandle, state: State<App>, theme: Theme) -> Result<(), String> {
    let changed = state.change_theme(theme).map_err(|error| error.to_string());
    windows::set_theme(&app, theme);
    changed
}

/// On the main thread, like everything that touches the menu.
#[tauri::command]
pub fn update_menu(
    app: AppHandle,
    window: WebviewWindow,
    app_menu: State<AppMenu>,
    state: MenuState,
) -> Result<(), String> {
    let title = menu::title(&state);
    if window.title().is_ok_and(|current| current != title) {
        window.set_title(title).map_err(|error| error.to_string())?;
    }
    app_menu.update(&app, window.label(), state);
    Ok(())
}

#[tauri::command]
pub async fn google_sign_in(
    window: WebviewWindow,
    sign_in: State<'_, SignIn>,
) -> Result<Tokens, String> {
    let canceled = sign_in.begin();
    let listener = Listener::bind().map_err(|error| error.to_string())?;
    links::open(&listener.address())?;
    let tokens = tauri::async_runtime::spawn_blocking(move || listener.wait(PATIENCE, &canceled))
        .await
        .map_err(|error| error.to_string())??;
    let _ = window.set_focus();
    Ok(tokens)
}

#[tauri::command]
pub fn cancel_google_sign_in(sign_in: State<SignIn>) {
    sign_in.cancel();
}

#[tauri::command]
pub fn flushed(window: WebviewWindow, windows: State<Windows>) {
    windows.flushed(window.label());
}

#[tauri::command]
pub fn startup_mark(name: String) {
    trace::mark(&name);
}
