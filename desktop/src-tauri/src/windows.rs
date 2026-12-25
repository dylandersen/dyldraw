//! Windows, and everything that has to be written before one goes away. The
//! main window is only ever hidden, so it's back at once. Others are closed.

use std::{
    collections::{HashMap, HashSet},
    sync::{Condvar, Mutex, MutexGuard, PoisonError},
    time::Duration,
};

use objc2::MainThreadMarker;
use objc2_app_kit::NSWindow;
use objc2_foundation::{NSPoint, ns_string};
use percent_encoding::{AsciiSet, NON_ALPHANUMERIC, utf8_percent_encode};
use serde::Serialize;
use tauri::{
    AppHandle, CloseRequestApi, Emitter, Manager, TitleBarStyle, WebviewUrl, WebviewWindow,
    WebviewWindowBuilder, WindowEvent,
    webview::{NewWindowResponse, PageLoadEvent},
};

use crate::{
    App, links, mac,
    menu::AppMenu,
    theme::{Theme, background},
    trace, traffic_lights, webview,
};

const MAIN: &str = "main";
const BOARD_ID: &AsciiSet = &NON_ALPHANUMERIC.remove(b'-').remove(b'_');
/// How long the page gets to write what it still has.
const FLUSH_LIMIT: Duration = Duration::from_millis(1500);

/// What can be done without a window in view: it brings the main one back.
pub const SHOWS_WINDOW: &[&str] = &[
    "new-board",
    "new-from-template",
    "all-boards",
    "open-files",
    "open-link",
    "account",
    "download-all",
    "shortcuts",
];

#[derive(Default)]
pub struct Windows {
    state: Mutex<State>,
    flushed: Condvar,
}

#[derive(Default)]
struct State {
    /// windows with a page in them that can answer
    live: HashSet<String>,
    /// how many answers to `flush` each window still owes
    flushing: HashMap<String, usize>,
    closing: HashSet<String>,
    fullscreen: HashSet<String>,
    last_focused: Option<String>,
    is_quitting: bool,
    opened: usize,
}

impl Windows {
    fn state(&self) -> MutexGuard<'_, State> {
        self.state.lock().unwrap_or_else(PoisonError::into_inner)
    }

    /// The answer to `flush`.
    pub fn flushed(&self, label: &str) {
        let mut state = self.state();
        if let Some(owed) = state.flushing.get_mut(label) {
            *owed = owed.saturating_sub(1);
        }
        self.flushed.notify_all();
    }
}

#[derive(Serialize, Clone)]
struct MenuEvent<'a> {
    id: &'a str,
    /// what's on the clipboard, for `open-link`
    #[serde(skip_serializing_if = "Option::is_none")]
    text: Option<String>,
}

#[derive(Serialize, Clone)]
struct Fullscreen {
    on: bool,
}

pub fn create_main(app: &AppHandle, mtm: MainThreadMarker) -> tauri::Result<()> {
    let window = build(app, MAIN, "index.html".to_owned(), mtm)?;
    if let Some(ns_window) = mac::ns_window(&window, mtm) {
        // the system writes this down with every move, and brings a window back
        // that would be on a screen that's gone
        let name = if app.state::<App>().other_folder().is_none() {
            ns_string!("main")
        } else {
            ns_string!("main, other folder")
        };
        if !ns_window.setFrameUsingName(name) {
            ns_window.center();
        }
        ns_window.setFrameAutosaveName(name);
    }
    window.show()?;
    window.set_focus()?;
    trace::mark("window shown");
    Ok(())
}

/// A second window next to the one in front.
pub fn open_another(app: &AppHandle, board_id: Option<&str>) {
    let Some(mtm) = MainThreadMarker::new() else {
        return;
    };
    let label = {
        let windows = app.state::<Windows>();
        let mut state = windows.state();
        state.opened += 1;
        format!("window-{}", state.opened)
    };
    let page = match board_id {
        // the page looks for exactly these characters in its address
        Some(id) => format!("#board={}", utf8_percent_encode(id, BOARD_ID)),
        // the page makes a board for it
        None => "?new".to_owned(),
    };
    let previous = front(app).and_then(|window| {
        let is_plain =
            window.is_visible().unwrap_or(false) && !window.is_fullscreen().unwrap_or(false);
        is_plain.then(|| mac::ns_window(&window, mtm)).flatten()
    });
    let shown = build(app, &label, page, mtm).and_then(|window| {
        if let Some(ns_window) = mac::ns_window(&window, mtm) {
            match previous {
                Some(previous) => cascade(&previous, &ns_window),
                None => ns_window.center(),
            }
        }
        window.show()?;
        window.set_focus()
    });
    if let Err(error) = shown {
        mac::alert(
            None,
            "There\u{2019}s no new window",
            &error.to_string(),
            mtm,
        );
    }
}

fn cascade(previous: &NSWindow, next: &NSWindow) {
    next.setFrame_display(previous.frame(), false);
    let corner = previous.cascadeTopLeftFromPoint(NSPoint::new(0., 0.));
    next.cascadeTopLeftFromPoint(corner);
}

fn build(
    app: &AppHandle,
    label: &str,
    page: String,
    mtm: MainThreadMarker,
) -> tauri::Result<WebviewWindow> {
    let is_dark = app.state::<App>().theme().is_dark(mac::is_dark(mtm));
    let window = WebviewWindowBuilder::new(app, label, WebviewUrl::App(page.into()))
        .title("Dyldraw")
        .inner_size(1280., 800.)
        .min_inner_size(480., 400.)
        .title_bar_style(TitleBarStyle::Overlay)
        .hidden_title(true)
        // the page doesn't draw a background of its own until it has one, so
        // this is what shows while it loads
        .background_color(background(is_dark))
        .visible(false)
        // pictures and boards are dropped on the page, not on the window
        .disable_drag_drop_handler()
        .allow_link_preview(false)
        .with_webview_configuration(webview::configuration(
            app.state::<App>().other_folder(),
            mtm,
        ))
        .on_navigation(|url| webview::may_load(url.as_str()))
        .on_new_window(|url, _| {
            let _ = links::open(url.as_str());
            NewWindowResponse::Deny
        })
        .on_page_load(|window, load| {
            let windows = window.state::<Windows>();
            match load.event() {
                PageLoadEvent::Started => {
                    let mut state = windows.state();
                    state.live.insert(window.label().to_owned());
                    // a page that's gone doesn't answer any more
                    state.flushing.remove(window.label());
                    drop(state);
                    windows.flushed.notify_all();
                    trace::mark("page load started");
                }
                PageLoadEvent::Finished => trace::mark("page load finished"),
            }
        })
        .build()?;
    window.with_webview(|platform| webview::settle(&platform))?;
    if let Some(ns_window) = mac::ns_window(&window, mtm) {
        traffic_lights::keep(&ns_window, mtm);
    }
    trace::mark("window made");
    Ok(window)
}

/// The window that was used last, even if another app is in front now.
pub fn front(app: &AppHandle) -> Option<WebviewWindow> {
    let last = app.state::<Windows>().state().last_focused.clone();
    last.and_then(|label| app.get_webview_window(&label))
        .or_else(|| app.get_webview_window(MAIN))
}

fn is_visible(window: &WebviewWindow) -> bool {
    window.is_visible().unwrap_or(false) || window.is_minimized().unwrap_or(false)
}

/// Without a window in view, there's nothing to export, print or zoom.
fn tell_menu(app: &AppHandle) {
    let any = app.webview_windows().values().any(is_visible);
    app.state::<AppMenu>().allow_for_window(any);
}

/// The front window, or the main one if there's nothing to see.
fn front_shown(app: &AppHandle) -> Option<WebviewWindow> {
    let front = front(app).filter(is_visible);
    if front.is_some() {
        return front;
    }
    show_main(app);
    app.get_webview_window(MAIN)
}

pub fn show_main(app: &AppHandle) {
    let Some(window) = app.get_webview_window(MAIN) else {
        return;
    };
    let was_hidden = !is_visible(&window);
    let _ = window.unminimize();
    let _ = window.show();
    let _ = window.set_focus();
    if was_hidden {
        let _ = window.emit_to(MAIN, "shown", ());
        tell_menu(app);
    }
}

pub fn send_menu(app: &AppHandle, id: &str) {
    let window = if SHOWS_WINDOW.contains(&id) || id.starts_with("open-board:") {
        front_shown(app)
    } else {
        // changing the theme works without a window, undoing shouldn't
        front(app).filter(|window| is_visible(window) || id.starts_with("theme:"))
    };
    if let Some(window) = window {
        let text = if id == "open-link" {
            mac::clipboard_text()
        } else {
            None
        };
        let _ = window.emit_to(window.label(), "menu", MenuEvent { id, text });
    }
}

/// Something is waiting in `take_opened`.
pub fn announce_opened(app: &AppHandle) {
    if let Some(window) = front_shown(app) {
        let _ = window.set_focus();
        let _ = window.emit_to(window.label(), "opened", ());
    }
}

pub fn on_event(app: &AppHandle, label: &str, event: &WindowEvent) {
    match event {
        WindowEvent::CloseRequested { api, .. } => close(app, label, api),
        WindowEvent::Focused(true) => {
            app.state::<Windows>().state().last_focused = Some(label.to_owned());
            app.state::<AppMenu>().window_focused(app, label);
            show_fullscreen_of_front(app);
            tell_menu(app);
        }
        WindowEvent::Resized(_) => tell_fullscreen(app, label),
        WindowEvent::ThemeChanged(_) => paint_backgrounds(app),
        WindowEvent::Destroyed => {
            let windows = app.state::<Windows>();
            let mut state = windows.state();
            state.live.remove(label);
            state.flushing.remove(label);
            state.fullscreen.remove(label);
            state.last_focused.take_if(|last| last == label);
            drop(state);
            windows.flushed.notify_all();
            app.state::<AppMenu>().window_closed(label);
            tell_menu(app);
        }
        _ => {}
    }
}

fn tell_fullscreen(app: &AppHandle, label: &str) {
    let Some(window) = app.get_webview_window(label) else {
        return;
    };
    let on = window.is_fullscreen().unwrap_or(false);
    let changed = {
        let windows = app.state::<Windows>();
        let mut state = windows.state();
        if on {
            state.fullscreen.insert(label.to_owned())
        } else {
            state.fullscreen.remove(label)
        }
    };
    if changed {
        let _ = window.emit_to(label, "fullscreen", Fullscreen { on });
        show_fullscreen_of_front(app);
    }
}

fn show_fullscreen_of_front(app: &AppHandle) {
    let is_on = front(app).is_some_and(|window| window.is_fullscreen().unwrap_or(false));
    app.state::<AppMenu>().show_fullscreen(is_on);
}

pub fn set_theme(app: &AppHandle, theme: Theme) {
    app.set_theme(theme.native());
    paint_backgrounds(app);
}

fn paint_backgrounds(app: &AppHandle) {
    let Some(mtm) = MainThreadMarker::new() else {
        return;
    };
    let color = background(app.state::<App>().theme().is_dark(mac::is_dark(mtm)));
    for window in app.webview_windows().into_values() {
        let _ = window.set_background_color(Some(color));
    }
}

fn close(app: &AppHandle, label: &str, api: &CloseRequestApi) {
    api.prevent_close();
    if !app
        .state::<Windows>()
        .state()
        .closing
        .insert(label.to_owned())
    {
        return;
    }
    let (app, label) = (app.clone(), label.to_owned());
    // not on the main thread, which the page needs to answer
    std::thread::spawn(move || {
        flush(&app, std::slice::from_ref(&label));
        if let Some(window) = app.get_webview_window(&label) {
            if label == MAIN {
                leave_fullscreen(&window);
                let _ = window.hide();
                let _ = window.emit_to(MAIN, "hidden", ());
                tell_menu(&app);
            } else {
                let _ = window.destroy();
            }
        }
        app.state::<Windows>().state().closing.remove(&label);
    });
}

/// Hiding a window that fills the screen would leave the screen black.
fn leave_fullscreen(window: &WebviewWindow) {
    if window.is_fullscreen().unwrap_or(false) {
        let _ = window.set_fullscreen(false);
        for _ in 0..60 {
            std::thread::sleep(Duration::from_millis(50));
            if !window.is_fullscreen().unwrap_or(false) {
                // the end of the animation
                std::thread::sleep(Duration::from_millis(100));
                break;
            }
        }
    }
}

/// Has these windows write everything, and waits for it, but not forever.
fn flush(app: &AppHandle, labels: &[String]) {
    let windows = app.state::<Windows>();
    let asked: Vec<&String> = {
        let mut state = windows.state();
        let asked = labels
            .iter()
            .filter(|label| state.live.contains(*label))
            .collect::<Vec<_>>();
        for label in &asked {
            *state.flushing.entry((*label).clone()).or_default() += 1;
        }
        asked
    };
    for label in &asked {
        let _ = app.emit_to(label.as_str(), "flush", ());
    }
    let is_owed = |state: &mut State| {
        asked
            .iter()
            .any(|label| state.flushing.get(*label).is_some_and(|owed| *owed > 0))
    };
    let (mut state, waited) = windows
        .flushed
        .wait_timeout_while(windows.state(), FLUSH_LIMIT, is_owed)
        .unwrap_or_else(PoisonError::into_inner);
    if waited.timed_out() {
        for label in &asked {
            state.flushing.remove(*label);
        }
    }
    trace::mark(if waited.timed_out() {
        "flush gave up"
    } else {
        "flushed"
    });
}

/// `false` if there's nothing to wait for.
pub fn flush_before_quitting(app: &AppHandle) -> bool {
    let labels: Vec<String> = {
        let windows = app.state::<Windows>();
        let mut state = windows.state();
        if state.is_quitting {
            return true;
        }
        if state.live.is_empty() {
            return false;
        }
        state.is_quitting = true;
        state.live.iter().cloned().collect()
    };
    let app = app.clone();
    std::thread::spawn(move || {
        flush(&app, &labels);
        let _ = app.run_on_main_thread(|| {
            if let Some(mtm) = MainThreadMarker::new() {
                mac::finish_quitting(mtm);
            }
        });
    });
    true
}
