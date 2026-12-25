//! Which addresses belong to the app, and which go to the default browser.

use objc2_app_kit::NSWorkspace;
use objc2_foundation::{NSString, NSURL};
use tauri::Url;

pub const WEBSITE: &str = "https://dyldraw.com";

/// An address that may be handed to another app. Everything else (`file:`, the
/// schemes other apps react to) could do something nobody asked for.
pub fn external(url: &str) -> Option<Url> {
    let url = Url::parse(url).ok()?;
    match url.scheme() {
        "http" | "https" => url.has_host().then_some(url),
        "mailto" => Some(url),
        _ => None,
    }
}

/// The page itself. `about:blank` is what a window shows before that.
pub fn is_app(url: &str) -> bool {
    let Ok(url) = Url::parse(url) else {
        return false;
    };
    match url.scheme() {
        "tauri" => url.host_str() == Some("localhost"),
        "http" => cfg!(dev) && url.host_str() == Some("localhost") && url.port() == Some(3002),
        "about" => url.path() == "blank",
        _ => false,
    }
}

/// Opens it in the default browser or mail app.
pub fn open(url: &str) -> Result<(), String> {
    let url = external(url).ok_or("Only web and mail addresses can be opened")?;
    let opened = NSURL::URLWithString(&NSString::from_str(url.as_str()))
        .is_some_and(|url| NSWorkspace::sharedWorkspace().openURL(&url));
    if opened {
        Ok(())
    } else {
        Err(format!("Nothing on this Mac opens {}", url.scheme()))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_web_and_mail_leave_the_app() {
        for url in [
            "https://excalidraw.com/?a=b#c",
            "HTTP://EXAMPLE.com",
            "mailto:someone@example.com?subject=Hi",
        ] {
            assert!(external(url).is_some(), "{url}");
        }
        for url in [
            "",
            "example.com",
            "/etc/passwd",
            "file:///etc/passwd",
            "javascript:alert(1)",
            "data:text/html,hi",
            "tauri://localhost",
            "dyldraw://open/#json=1",
            "ssh://example.com",
            "x-apple.systempreferences:",
            "https://",
        ] {
            assert!(external(url).is_none(), "{url}");
        }
    }

    #[test]
    fn the_page_stays_in_the_app() {
        assert!(is_app("tauri://localhost/"));
        assert!(is_app("tauri://localhost/index.html#board=1"));
        assert!(is_app("about:blank"));
        for url in [
            "https://dyldraw.com",
            "tauri://example.com/",
            "https://localhost/",
            "http://localhost:80/",
            "about:config",
            "blob:tauri://localhost/1",
            "file:///",
        ] {
            assert!(!is_app(url), "{url}");
        }
    }
}
