//! Files that come from outside: opened from the Finder, picked in a panel, or
//! saved somewhere by name.

use std::{
    ffi::OsStr,
    fs,
    io::Write,
    path::{Path, PathBuf},
    sync::{Mutex, PoisonError},
};

use base64::{Engine, engine::general_purpose::STANDARD as BASE64};
use block2::RcBlock;
use objc2::{MainThreadMarker, rc::Retained};
use objc2_app_kit::{NSModalResponse, NSModalResponseOK, NSOpenPanel, NSSavePanel, NSWindow};
use objc2_foundation::{NSArray, NSString, NSURL};
use objc2_uniform_type_identifiers::UTType;
use serde::Serialize;
use tauri::{
    AppHandle, Url, WebviewWindow,
    async_runtime::{Sender, channel},
};

use crate::mac;

const MAX_SIZE: u64 = 100 * 1024 * 1024;
const OPENS: &[&str] = &["excalidraw", "excalidrawlib", "json"];

#[derive(Default)]
pub struct Inbox(Mutex<Vec<Url>>);

#[derive(Default, Serialize)]
pub struct Opened {
    files: Vec<TextFile>,
    urls: Vec<String>,
}

#[derive(Serialize)]
struct TextFile {
    name: String,
    contents: String,
}

#[derive(Serialize)]
pub struct PickedFile {
    name: String,
    base64: String,
}

impl Inbox {
    /// `true` if there was something in it for us.
    pub fn add(&self, urls: Vec<Url>) -> bool {
        let mut waiting = self.0.lock().unwrap_or_else(PoisonError::into_inner);
        let before = waiting.len();
        waiting.extend(
            urls.into_iter()
                .filter(|url| matches!(url.scheme(), "file" | "dyldraw")),
        );
        waiting.len() > before
    }

    /// Empties it. The second part is what couldn't be read, and why.
    pub fn take(&self) -> (Opened, Vec<(String, String)>) {
        let urls = std::mem::take(&mut *self.0.lock().unwrap_or_else(PoisonError::into_inner));
        let mut opened = Opened::default();
        let mut failed = Vec::new();
        for url in urls {
            if url.scheme() == "dyldraw" {
                opened.urls.push(url.into());
                continue;
            }
            let Ok(path) = url.to_file_path() else {
                continue;
            };
            let name = name_of(&path);
            match read_text(&path) {
                Ok(contents) => opened.files.push(TextFile { name, contents }),
                Err(reason) => failed.push((name, reason)),
            }
        }
        (opened, failed)
    }
}

fn name_of(path: &Path) -> String {
    path.file_name()
        .unwrap_or(OsStr::new("?"))
        .to_string_lossy()
        .into_owned()
}

fn read_text(path: &Path) -> Result<String, String> {
    let is_ours = path
        .extension()
        .and_then(OsStr::to_str)
        .is_some_and(|extension| OPENS.contains(&extension.to_lowercase().as_str()));
    if !is_ours {
        return Err("Dyldraw opens .excalidraw files and libraries.".to_owned());
    }
    String::from_utf8(read(path)?).map_err(|_| "There\u{2019}s no drawing in this file.".to_owned())
}

fn read(path: &Path) -> Result<Vec<u8>, String> {
    let read = |path| {
        let info = fs::metadata(path)?;
        if !info.is_file() {
            return Err(std::io::Error::other("This isn\u{2019}t a file."));
        }
        if info.len() > MAX_SIZE {
            return Err(std::io::Error::other("Files can be up to 100 MB."));
        }
        fs::read(path)
    };
    read(path).map_err(|error: std::io::Error| match error.kind() {
        std::io::ErrorKind::NotFound => "It isn\u{2019}t there any more.".to_owned(),
        std::io::ErrorKind::PermissionDenied => {
            "This Mac doesn\u{2019}t let Dyldraw read it.".to_owned()
        }
        _ => error.to_string(),
    })
}

/// Writes next to the file and swaps, so a full disk leaves the old one whole.
fn write(path: &Path, bytes: &[u8]) -> Result<(), String> {
    let mut hidden = std::ffi::OsString::from(".");
    hidden.push(path.file_name().ok_or("This file has no name")?);
    hidden.push(format!(".{}.tmp", std::process::id()));
    let draft = path.with_file_name(hidden);
    let written = fs::File::create(&draft)
        .and_then(|mut file| {
            file.write_all(bytes)?;
            file.sync_all()
        })
        .and_then(|()| fs::rename(&draft, path));
    written.map_err(|error| {
        let _ = fs::remove_file(&draft);
        error.to_string()
    })
}

/// A name from the page, as it goes into the panel. Slashes and leading dots
/// would mean something else there.
pub fn clean_name(name: &str) -> String {
    let name: String = name
        .chars()
        .map(|c| if matches!(c, '/' | ':') { '-' } else { c })
        .filter(|c| !c.is_control())
        .collect();
    match name.trim().trim_start_matches('.') {
        "" => "Untitled".to_owned(),
        name => name.to_owned(),
    }
}

/// Asks where to save it. `false` if nobody wanted to.
pub async fn save(window: WebviewWindow, name: String, bytes: Vec<u8>) -> Result<bool, String> {
    let paths = ask(&window, move |parent, mtm, answer| {
        let panel = NSSavePanel::savePanel(mtm);
        panel.setNameFieldStringValue(&NSString::from_str(&name));
        panel.setExtensionHidden(false);
        panel.setCanSelectHiddenExtension(true);
        if let Some(kind) = Path::new(&name)
            .extension()
            .and_then(OsStr::to_str)
            .and_then(kind_of)
        {
            // adds the extension again if somebody takes it away
            panel.setAllowedContentTypes(&NSArray::from_retained_slice(&[kind]));
        }
        let chosen = panel.clone();
        let done = move |response| {
            let paths = (response == NSModalResponseOK)
                .then(|| chosen.URL().and_then(|url| path_of(&url)))
                .flatten();
            let _ = answer.try_send(paths.into_iter().collect());
        };
        show(&panel, parent, done);
    })
    .await?;
    let Some(path) = paths.into_iter().next() else {
        return Ok(false);
    };
    write(&path, &bytes)?;
    Ok(true)
}

pub async fn pick(
    window: WebviewWindow,
    extensions: Vec<String>,
    multiple: bool,
    description: String,
) -> Result<Vec<PickedFile>, String> {
    let paths = ask(&window, move |parent, mtm, answer| {
        let panel = NSOpenPanel::openPanel(mtm);
        panel.setAllowsMultipleSelection(multiple);
        panel.setCanChooseDirectories(false);
        if !description.is_empty() {
            panel.setMessage(Some(&NSString::from_str(&description)));
        }
        let kinds: Vec<_> = extensions
            .iter()
            .filter_map(|extension| kind_of(extension.trim_start_matches('.')))
            .collect();
        if !kinds.is_empty() {
            panel.setAllowedContentTypes(&NSArray::from_retained_slice(&kinds));
        }
        let chosen = panel.clone();
        let done = move |response| {
            let paths = if response == NSModalResponseOK {
                chosen
                    .URLs()
                    .iter()
                    .filter_map(|url| path_of(&url))
                    .collect()
            } else {
                Vec::new()
            };
            let _ = answer.try_send(paths);
        };
        show(&panel, parent, done);
    })
    .await?;
    paths
        .iter()
        .map(|path| {
            let name = name_of(path);
            match read(path) {
                Ok(bytes) => Ok(PickedFile {
                    name,
                    base64: BASE64.encode(bytes),
                }),
                Err(reason) => Err(format!("{name} can\u{2019}t be opened. {reason}")),
            }
        })
        .collect()
}

/// Runs `open` on the main thread and waits for what was chosen.
async fn ask(
    window: &WebviewWindow,
    open: impl FnOnce(Option<Retained<NSWindow>>, MainThreadMarker, Sender<Vec<PathBuf>>)
    + Send
    + 'static,
) -> Result<Vec<PathBuf>, String> {
    let (answer, mut chosen) = channel(1);
    let parent = window.clone();
    window
        .run_on_main_thread(move || {
            if let Some(mtm) = MainThreadMarker::new() {
                open(mac::ns_window(&parent, mtm), mtm, answer);
            }
        })
        .map_err(|error| error.to_string())?;
    // nothing comes when the window was closed with the panel still open
    Ok(chosen.recv().await.unwrap_or_default())
}

fn show(
    panel: &NSSavePanel,
    parent: Option<Retained<NSWindow>>,
    done: impl Fn(NSModalResponse) + 'static,
) {
    match parent {
        Some(parent) => {
            panel.beginSheetModalForWindow_completionHandler(&parent, &RcBlock::new(done));
        }
        None => done(panel.runModal()),
    }
}

fn kind_of(extension: &str) -> Option<Retained<UTType>> {
    UTType::typeWithFilenameExtension(&NSString::from_str(extension))
}

fn path_of(url: &NSURL) -> Option<PathBuf> {
    url.path().map(|path| PathBuf::from(path.to_string()))
}

/// Says which files couldn't be opened.
pub fn report(app: &AppHandle, window: WebviewWindow, failed: Vec<(String, String)>) {
    let Some((name, reason)) = failed.into_iter().next() else {
        return;
    };
    let _ = app.run_on_main_thread(move || {
        if let Some(mtm) = MainThreadMarker::new() {
            mac::alert(
                mac::ns_window(&window, mtm).as_deref(),
                &format!("\u{201c}{name}\u{201d} can\u{2019}t be opened"),
                &reason,
                mtm,
            );
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn names_for_the_panel() {
        assert_eq!(clean_name("My board.png"), "My board.png");
        assert_eq!(clean_name("a/b:c\n.excalidraw"), "a-b-c.excalidraw");
        assert_eq!(clean_name("../../x"), "-..-x");
        assert_eq!(clean_name(" .. "), "Untitled");
    }

    #[test]
    fn opened_files_and_links() {
        let dir = std::env::temp_dir().join(format!("dyldraw-files-{}", std::process::id()));
        fs::create_dir_all(&dir).unwrap();
        let url = |name: &str| Url::from_file_path(dir.join(name)).unwrap();
        fs::write(dir.join("Größe 1.excalidraw"), "{\"a\":\"é\"}").unwrap();
        fs::write(dir.join("binary.excalidraw"), [0xff, 0xfe]).unwrap();
        fs::write(dir.join("notes.txt"), "hi").unwrap();

        let inbox = Inbox::default();
        assert!(!inbox.add(vec![Url::parse("https://example.com").unwrap()]));
        assert!(inbox.add(vec![
            url("Größe 1.excalidraw"),
            url("binary.excalidraw"),
            url("notes.txt"),
            url("missing.excalidraw"),
            Url::parse("dyldraw://open/#board=1").unwrap(),
        ]));
        let (opened, failed) = inbox.take();
        assert_eq!(opened.urls, ["dyldraw://open/#board=1"]);
        assert_eq!(opened.files.len(), 1);
        assert_eq!(opened.files[0].name, "Größe 1.excalidraw");
        assert_eq!(opened.files[0].contents, "{\"a\":\"é\"}");
        assert_eq!(failed.len(), 3);
        assert!(inbox.take().0.urls.is_empty());

        write(&dir.join("new.png"), b"1").unwrap();
        write(&dir.join("new.png"), b"22").unwrap();
        assert_eq!(fs::read(dir.join("new.png")).unwrap(), b"22");
        assert!(write(&dir.join("no/such/folder.png"), b"1").is_err());
        assert_eq!(fs::read_dir(&dir).unwrap().count(), 4);
        fs::remove_dir_all(dir).unwrap();
    }
}
