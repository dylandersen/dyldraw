//! The menu bar. Most of it only tells the page what was chosen, as a `menu`
//! event with the id.
//!
//! A key goes to the page first. The shortcut of an item is only looked at when
//! the page didn't `preventDefault()`, so nothing happens twice.

use std::{
    cell::RefCell,
    collections::HashMap,
    sync::{
        Mutex, PoisonError,
        atomic::{AtomicBool, Ordering},
    },
};

use serde::Deserialize;
use tauri::{
    AppHandle, Manager, Wry,
    menu::{
        AboutMetadata, CheckMenuItem, CheckMenuItemBuilder, Menu, MenuBuilder, MenuItem,
        MenuItemBuilder, PredefinedMenuItem, Submenu, SubmenuBuilder,
    },
};

use crate::{links, theme::Theme, windows};

#[derive(Debug, Clone, Default, PartialEq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MenuState {
    theme: Theme,
    is_map_open: bool,
    is_signed_in: bool,
    title: String,
    recent: Vec<Recent>,
}

#[derive(Debug, Clone, PartialEq, Deserialize)]
struct Recent {
    id: String,
    name: String,
}

const MAX_RECENT: usize = 10;
/// see `chosen`
const HANDLED_HERE: &[&str] = &["new-window", "website"];
// the system's own words
const ENTER_FULLSCREEN: &str = "Enter Full Screen";
const EXIT_FULLSCREEN: &str = "Exit Full Screen";

/// The parts that change, and what each window wants them to be.
pub struct AppMenu {
    account: MenuItem<Wry>,
    recent: Submenu<Wry>,
    map: CheckMenuItem<Wry>,
    themes: [(Theme, CheckMenuItem<Wry>); 3],
    fullscreen: PredefinedMenuItem<Wry>,
    /// what only makes sense with a window in view
    for_window: Vec<MenuItem<Wry>>,
    has_window: AtomicBool,
    states: Mutex<States>,
}

#[derive(Default)]
struct States {
    by_window: HashMap<String, MenuState>,
    /// whose state the menu shows
    shown: Option<MenuState>,
}

pub fn build(app: &AppHandle) -> tauri::Result<Menu<Wry>> {
    let for_window = RefCell::new(Vec::new());
    let item = |id: &str, text: &str, shortcut: &str| {
        let builder = MenuItemBuilder::with_id(id, text);
        let item = if shortcut.is_empty() {
            builder.build(app)
        } else {
            builder.accelerator(shortcut).build(app)
        }?;
        if !windows::SHOWS_WINDOW.contains(&id) && !HANDLED_HERE.contains(&id) {
            for_window.borrow_mut().push(item.clone());
        }
        tauri::Result::Ok(item)
    };
    let check = |id: &str, text: &str| CheckMenuItemBuilder::with_id(id, text).build(app);

    let account = item("account", "Sign in to sync", "")?;
    let about = AboutMetadata {
        name: Some("Dyldraw".into()),
        version: Some(app.package_info().version.to_string()),
        ..Default::default()
    };
    let dyldraw = SubmenuBuilder::new(app, "Dyldraw")
        .about(Some(about))
        .separator()
        .item(&account)
        .separator()
        .services()
        .separator()
        .hide()
        .hide_others()
        .show_all()
        .separator()
        .quit()
        .build()?;

    let recent = SubmenuBuilder::new(app, "Open recent")
        .enabled(false)
        .build()?;
    let file = SubmenuBuilder::new(app, "File")
        .item(&item("new-board", "New board", "Cmd+N")?)
        .item(&item("new-window", "New window", "Shift+Cmd+N")?)
        .item(&item("new-from-template", "New from template\u{2026}", "")?)
        .separator()
        .item(&item("all-boards", "All boards", "Cmd+O")?)
        .item(&recent)
        .item(&item("open-files", "Open files\u{2026}", "Shift+Cmd+O")?)
        .item(&item("open-link", "Open a link from the clipboard", "")?)
        .separator()
        .item(&item("rename-board", "Rename board", "")?)
        .item(&item("duplicate-board", "Duplicate board", "")?)
        .item(&item("trash-board", "Move board to the trash", "")?)
        .separator()
        .item(&item("share", "Share\u{2026}", "")?)
        .item(&item(
            "export-image",
            "Export an image\u{2026}",
            "Shift+Cmd+E",
        )?)
        .item(&item(
            "download-board",
            "Download a copy\u{2026}",
            "Shift+Cmd+S",
        )?)
        .item(&item("download-all", "Download all boards\u{2026}", "")?)
        .separator()
        .item(&item("print", "Print\u{2026}", "Cmd+P")?)
        .separator()
        .item(&PredefinedMenuItem::close_window(
            app,
            Some("Close window"),
        )?)
        .build()?;

    // Not the system's undo and redo: those would only reach text fields
    let edit = SubmenuBuilder::new(app, "Edit")
        .item(&item("undo", "Undo", "Cmd+Z")?)
        .item(&item("redo", "Redo", "Shift+Cmd+Z")?)
        .separator()
        .cut()
        .copy()
        .paste()
        .item(&PredefinedMenuItem::select_all(app, Some("Select all"))?)
        .separator()
        .item(&item("find", "Find on this board", "Cmd+F")?)
        .build()?;

    let insert = SubmenuBuilder::new(app, "Insert")
        .item(&item("sticky-note", "Sticky note", "")?)
        .item(&item("comment", "Comment", "")?)
        .item(&item("table", "Table", "")?)
        .item(&item("diagram", "Diagram\u{2026}", "")?)
        .item(&item("shapes", "Shapes\u{2026}", "")?)
        .separator()
        .item(&item("timer", "Timer", "")?)
        .item(&item("vote", "Vote", "")?)
        .build()?;

    let map = check("map", "Map")?;
    let themes = [
        (Theme::Light, check("theme:light", "Light")?),
        (Theme::Dark, check("theme:dark", "Dark")?),
        (Theme::System, check("theme:system", "Same as system")?),
    ];
    let appearance = SubmenuBuilder::new(app, "Appearance")
        .item(&themes[0].1)
        .item(&themes[1].1)
        .item(&themes[2].1)
        .build()?;
    let fullscreen = PredefinedMenuItem::fullscreen(app, Some(ENTER_FULLSCREEN))?;
    let view = SubmenuBuilder::new(app, "View")
        .item(&item("zoom-in", "Zoom in", "Cmd+NumpadAdd")?)
        .item(&item("zoom-out", "Zoom out", "Cmd+-")?)
        .item(&item("zoom-reset", "Actual size", "Cmd+0")?)
        .item(&item("zoom-fit", "Fit everything", "")?)
        .separator()
        .item(&map)
        .item(&item("present", "Present", "")?)
        .item(&item("version-history", "Version history", "")?)
        .item(&item("command-palette", "Command palette", "Cmd+/")?)
        .separator()
        .item(&appearance)
        .separator()
        .item(&fullscreen)
        .build()?;

    let window = SubmenuBuilder::new(app, "Window")
        .minimize()
        .maximize()
        .separator()
        .bring_all_to_front()
        .build()?;
    let help = SubmenuBuilder::new(app, "Help")
        .item(&item("shortcuts", "Keyboard shortcuts", "")?)
        .item(&item("website", "Dyldraw on the web", "")?)
        .build()?;

    let menu = MenuBuilder::new(app)
        .items(&[&dyldraw, &file, &edit, &insert, &view, &window, &help])
        .build()?;
    app.manage(AppMenu {
        account,
        recent,
        map,
        themes,
        fullscreen,
        for_window: for_window.into_inner(),
        has_window: AtomicBool::new(true),
        states: Mutex::default(),
    });
    // makes them the system's own: the list of windows, and the search field
    app.set_menu(menu.clone())?;
    window.set_as_windows_menu_for_nsapp()?;
    help.set_as_help_menu_for_nsapp()?;
    Ok(menu)
}

pub fn chosen(app: &AppHandle, id: &str) {
    match id {
        "new-window" => windows::open_another(app, None),
        "website" => {
            let _ = links::open(links::WEBSITE);
        }
        _ => {
            windows::send_menu(app, id);
            // the system has flipped the check mark by itself, but whether
            // anything changes is up to the page
            app.state::<AppMenu>().show_again(app);
        }
    }
}

impl AppMenu {
    /// What `window` wants the menu to say. Shown while that window is in front.
    pub fn update(&self, app: &AppHandle, window: &str, mut state: MenuState) {
        state.recent.truncate(MAX_RECENT);
        let mut states = self.states();
        states.by_window.insert(window.to_owned(), state);
        if windows::front(app).is_some_and(|front| front.label() == window) {
            self.show(app, &mut states, window);
        }
    }

    pub fn window_focused(&self, app: &AppHandle, window: &str) {
        self.show(app, &mut self.states(), window);
    }

    pub fn window_closed(&self, window: &str) {
        self.states().by_window.remove(window);
    }

    pub fn allow_for_window(&self, has_window: bool) {
        if self.has_window.swap(has_window, Ordering::Relaxed) == has_window {
            return;
        }
        for item in &self.for_window {
            let _ = item.set_enabled(has_window);
        }
        let _ = self.map.set_enabled(has_window);
    }

    pub fn show_fullscreen(&self, is_on: bool) {
        let _ = self.fullscreen.set_text(if is_on {
            EXIT_FULLSCREEN
        } else {
            ENTER_FULLSCREEN
        });
    }

    fn show_again(&self, app: &AppHandle) {
        let mut states = self.states();
        if let Some(front) = windows::front(app) {
            if let Some(shown) = &mut states.shown {
                // same words, but every check mark is set again
                shown.is_map_open = !shown.is_map_open;
            }
            self.show(app, &mut states, front.label());
        }
    }

    fn show(&self, app: &AppHandle, states: &mut States, window: &str) {
        let Some(next) = states.by_window.get(window) else {
            return;
        };
        let shown = states.shown.as_ref();
        if shown == Some(next) {
            return;
        }
        // a menu that didn't take a change is wrong until the next one, which
        // isn't worth more than that
        if shown.map(|shown| shown.is_signed_in) != Some(next.is_signed_in) {
            let _ = self.account.set_text(if next.is_signed_in {
                "Sign out"
            } else {
                "Sign in to sync"
            });
        }
        let _ = self.map.set_checked(next.is_map_open);
        for (theme, item) in &self.themes {
            let _ = item.set_checked(*theme == next.theme);
        }
        if shown.map(|shown| &shown.recent) != Some(&next.recent) {
            let _ = self.show_recent(app, &next.recent);
        }
        states.shown = Some(next.clone());
    }

    fn show_recent(&self, app: &AppHandle, boards: &[Recent]) -> tauri::Result<()> {
        while self.recent.remove_at(0)?.is_some() {}
        for board in boards {
            // an ampersand would underline the letter after it on Windows, and
            // disappears here, unless there are two
            let name = board.name.replace('&', "&&");
            let id = format!("open-board:{}", board.id);
            self.recent
                .append(&MenuItemBuilder::with_id(id, name).build(app)?)?;
        }
        self.recent.set_enabled(!boards.is_empty())
    }

    fn states(&self) -> std::sync::MutexGuard<'_, States> {
        self.states.lock().unwrap_or_else(PoisonError::into_inner)
    }
}

pub fn title(state: &MenuState) -> &str {
    if state.title.trim().is_empty() {
        "Dyldraw"
    } else {
        &state.title
    }
}
