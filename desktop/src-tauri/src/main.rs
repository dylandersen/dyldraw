//! Dyldraw for Mac: the web app in a window, with its drawings in a file and
//! the menus, windows and panels of the system.

mod commands;
mod db;
mod files;
mod links;
mod mac;
mod menu;
mod signin;
mod store;
mod theme;
mod trace;
mod traffic_lights;
mod webview;
mod windows;

use std::{
    path::{Path, PathBuf},
    sync::{Mutex, PoisonError},
};

use objc2::MainThreadMarker;
use tauri::{
    AppHandle, Manager, RunEvent, Wry,
    ipc::{Invoke, InvokeHandler},
    webview::PermissionResponse,
};

use crate::{
    db::{Queue, Trouble},
    files::Inbox,
    signin::SignIn,
    theme::Theme,
    windows::Windows,
};

const IDENTIFIER: &str = "com.dyldraw.desktop";

pub struct App {
    dir: PathBuf,
    /// `false` if `DYLDRAW_DATA_DIR` says where the drawings are
    is_own_folder: bool,
    theme: Mutex<Theme>,
}

impl App {
    fn new() -> Self {
        let elsewhere = std::env::var_os("DYLDRAW_DATA_DIR")
            .filter(|dir| !dir.is_empty())
            .map(PathBuf::from);
        let is_own_folder = elsewhere.is_none();
        let dir = elsewhere.unwrap_or_else(|| {
            std::env::home_dir()
                .unwrap_or_default()
                .join("Library/Application Support")
                .join(IDENTIFIER)
        });
        App {
            theme: Mutex::new(Theme::remembered(&dir)),
            dir,
            is_own_folder,
        }
    }

    fn other_folder(&self) -> Option<&Path> {
        (!self.is_own_folder).then_some(self.dir.as_path())
    }

    fn theme(&self) -> Theme {
        *self.theme.lock().unwrap_or_else(PoisonError::into_inner)
    }

    fn change_theme(&self, theme: Theme) -> std::io::Result<()> {
        let mut current = self.theme.lock().unwrap_or_else(PoisonError::into_inner);
        if *current == theme {
            return Ok(());
        }
        *current = theme;
        theme.remember(&self.dir)
    }
}

fn main() {
    trace::start();
    let app = App::new();
    // before anything else, so that the drawings are there when the page asks
    let queue = Queue::open(app.dir.clone()).expect("the system can start a thread");

    let commands: Box<InvokeHandler<Wry>> = Box::new(tauri::generate_handler![
        commands::take_opened,
        commands::save_file,
        commands::pick_files,
        commands::open_external,
        commands::new_window,
        commands::print_window,
        commands::set_theme,
        commands::update_menu,
        commands::google_sign_in,
        commands::cancel_google_sign_in,
        commands::flushed,
        commands::startup_mark,
    ]);

    tauri::Builder::default()
        .manage(app)
        .manage(queue)
        .manage(Inbox::default())
        .manage(SignIn::default())
        .manage(Windows::default())
        .enable_macos_default_menu(false)
        .invoke_handler(move |invoke: Invoke<Wry>| {
            // Tauri has checked by now that this window may
            if invoke.message.command().starts_with("store_") {
                let webview = invoke.message.webview();
                webview.state::<Queue>().answer(invoke);
                return true;
            }
            commands(invoke)
        })
        // nothing here films or listens, and embedded pages may not either
        .on_permission_request(|_, _| PermissionResponse::Deny)
        // the drawing is stored, so a page that crashed can start over
        .on_web_content_process_terminate(|webview| {
            let _ = webview.reload();
        })
        .on_menu_event(|app, event| menu::chosen(app, event.id().as_ref()))
        .setup(|app| Ok(set_up(app.handle())?))
        .build(tauri::generate_context!())
        .expect("the app's own configuration is valid")
        .run(on_event);
}

fn set_up(app: &AppHandle) -> tauri::Result<()> {
    trace::mark("set up");
    let mtm = MainThreadMarker::new().ok_or(tauri::Error::WindowNotFound)?;
    app.set_theme(app.state::<App>().theme().native());
    mac::extend_delegate(app, mtm);
    menu::build(app)?;
    windows::create_main(app, mtm)?;

    let (early, late) = (app.clone(), app.clone());
    app.state::<Queue>().watch(
        move |trouble| match trouble {
            Trouble::SetAside(old) => {
                let boards = match old.boards {
                    0 => "Nothing in it could be read.".to_owned(),
                    1 => "One board could be read and is here again.".to_owned(),
                    count => format!("{count} boards could be read and are here again."),
                };
                say(
                    &early,
                    "The file with your drawings was damaged",
                    format!(
                        "{boards} If you sign in, what\u{2019}s in the cloud comes back, too. \
                         The damaged file is kept in \u{201c}{}\u{201d}.",
                        old.folder.display()
                    ),
                );
            }
            Trouble::CantOpen(reason) => say(
                &early,
                "Your drawings can\u{2019}t be opened",
                format!(
                    "Nothing you draw now would be kept. Quit Dyldraw and open it again. {reason}"
                ),
            ),
        },
        move || {
            say(
                &late,
                "The file with your drawings is damaged",
                "Quit Dyldraw and open it again. It brings back everything that can be read."
                    .to_owned(),
            );
        },
    );
    Ok(())
}

/// An alert on the main window, from any thread.
fn say(app: &AppHandle, title: &'static str, text: String) {
    let handle = app.clone();
    let _ = app.run_on_main_thread(move || {
        if let Some(mtm) = MainThreadMarker::new() {
            let window = windows::front(&handle).and_then(|window| mac::ns_window(&window, mtm));
            mac::alert(window.as_deref(), title, &text, mtm);
        }
    });
}

fn on_event(app: &AppHandle, event: RunEvent) {
    match event {
        RunEvent::WindowEvent { label, event, .. } => windows::on_event(app, &label, &event),
        // may come before there's a page: it asks once it's ready
        RunEvent::Opened { urls } => {
            if app.state::<Inbox>().add(urls) {
                windows::announce_opened(app);
            }
        }
        RunEvent::Reopen {
            has_visible_windows: false,
            ..
        } => windows::show_main(app),
        // the last window going away doesn't quit an app on a Mac
        RunEvent::ExitRequested {
            code: None, api, ..
        } => api.prevent_exit(),
        RunEvent::Exit => {
            app.state::<Queue>().close();
            trace::mark("closed");
        }
        _ => {}
    }
}
