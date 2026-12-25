//! Makes a web view behave like the canvas of an app instead of a page in a
//! browser. Everything private is looked up by name first, so on a macOS that
//! doesn't have it the app still works, only without that detail.

use std::{
    hash::{DefaultHasher, Hash, Hasher},
    path::Path,
    sync::{
        OnceLock,
        atomic::{AtomicBool, Ordering},
    },
};

use block2::{Block, RcBlock};
use objc2::{
    ClassType, MainThreadMarker, msg_send,
    rc::Retained,
    runtime::{AnyClass, AnyObject, Bool, Imp, MessageReceiver, NSObjectProtocol, Sel},
    sel,
};
use objc2_app_kit::{
    NSEvent, NSMenu, NSPaperOrientation, NSPrintInfo, NSUserInterfaceItemIdentification, NSView,
};
use objc2_foundation::{NSArray, NSString, NSUUID};
use objc2_web_kit::{
    WKFrameInfo, WKNavigationAction, WKNavigationActionPolicy, WKNavigationType, WKPreferences,
    WKWebView, WKWebViewConfiguration, WKWebsiteDataStore,
};
use tauri::webview::PlatformWebview;

use crate::{links, mac};

/// For a web view that's about to be made.
/// `other_folder` is where the drawings are, if that's not the usual place.
pub fn configuration(
    other_folder: Option<&Path>,
    mtm: MainThreadMarker,
) -> Retained<WKWebViewConfiguration> {
    // SAFETY: on the main thread, and the private parts check what's there
    unsafe {
        let configuration = WKWebViewConfiguration::new(mtm);
        if let Some(folder) = other_folder {
            configuration.setWebsiteDataStore(&data_store_for(folder, mtm));
        }
        let preferences = configuration.preferences();
        draw_at_full_speed(&preferences);
        // an embedded page can't open the browser unless somebody clicked
        preferences.setJavaScriptCanOpenWindowsAutomatically(false);
        configuration
    }
}

/// What the page keeps in WebKit (who's signed in, the last board) belongs to
/// the drawings, so another folder gets its own.
unsafe fn data_store_for(folder: &Path, mtm: MainThreadMarker) -> Retained<WKWebsiteDataStore> {
    let id = |salt: u8| {
        let mut hasher = DefaultHasher::new();
        (salt, folder).hash(&mut hasher);
        u128::from(hasher.finish())
    };
    // SAFETY: on the main thread, and only called where it exists
    unsafe {
        let class: &AnyObject = WKWebsiteDataStore::class().as_ref();
        // since macOS 14
        let has_many: bool = msg_send![class, respondsToSelector: sel!(dataStoreForIdentifier:)];
        if has_many {
            let id = NSUUID::from_bytes((id(0) << 64 | id(1)).to_ne_bytes());
            WKWebsiteDataStore::dataStoreForIdentifier(&id, mtm)
        } else {
            WKWebsiteDataStore::nonPersistentDataStore(mtm)
        }
    }
}

/// WebKit holds pages near 60 frames a second, also on displays that do 120,
/// which shows as lag behind the pen. There's no public way to say otherwise,
/// only the switch from Safari's list of feature flags: "Prefer Page Rendering
/// Updates near 60fps". What the list and its setter are called has changed over
/// time, so all names are tried.
unsafe fn draw_at_full_speed(preferences: &WKPreferences) {
    const KEY: &str = "PreferPageRenderingUpdatesNear60FPSEnabled";
    let class: &AnyObject = WKPreferences::class().as_ref();
    for (list, set) in [
        (sel!(_features), sel!(_setEnabled:forFeature:)),
        (
            sel!(_internalDebugFeatures),
            sel!(_setEnabled:forInternalDebugFeature:),
        ),
        (
            sel!(_experimentalFeatures),
            sel!(_setEnabled:forExperimentalFeature:),
        ),
    ] {
        unsafe {
            let has_list: bool = msg_send![class, respondsToSelector: list];
            if !has_list || !preferences.respondsToSelector(set) {
                continue;
            }
            let features: Option<Retained<NSArray<AnyObject>>> =
                msg_send![class, performSelector: list];
            for feature in features.iter().flatten() {
                let has_key: bool = msg_send![&*feature, respondsToSelector: sel!(key)];
                if !has_key {
                    break;
                }
                let key: Option<Retained<NSString>> = msg_send![&*feature, key];
                if key.is_some_and(|key| key.to_string() == KEY) {
                    let _: () = preferences.send_message(set, (Bool::NO, &*feature));
                    crate::trace::mark("full frame rate");
                    return;
                }
            }
        }
    }
}

/// For a web view that was just made.
pub fn settle(webview: &PlatformWebview) {
    // SAFETY: this is the web view, and Tauri calls this on the main thread
    let Some(webview) = (unsafe { webview.inner().cast::<WKWebView>().as_ref() }) else {
        return;
    };
    unsafe {
        let set = sel!(_setRubberBandingEnabled:);
        if webview.respondsToSelector(set) {
            // no edge gives when the canvas is moved past it
            let _: () = msg_send![webview, _setRubberBandingEnabled: 0_usize];
        }
        extend_classes(webview);
    }
}

/// Set once links inside of embedded pages are told apart from the page itself.
static KNOWS_FRAMES: AtomicBool = AtomicBool::new(false);
static DECIDE: OnceLock<Imp> = OnceLock::new();

type Decide = unsafe extern "C-unwind" fn(
    &AnyObject,
    Sel,
    &WKWebView,
    &WKNavigationAction,
    &Block<dyn Fn(WKNavigationActionPolicy)>,
);

/// Tauri asks about every address without saying which frame it's for. An embed
/// may load any `https:` page, the window may not. Until (or unless)
/// `decide_policy` is in place, nothing but the app loads at all.
pub fn may_load(url: &str) -> bool {
    KNOWS_FRAMES.load(Ordering::Relaxed) || links::is_app(url)
}

/// The delegates and the web view are Tauri's; their classes get what's missing.
unsafe fn extend_classes(webview: &WKWebView) {
    unsafe {
        static ONCE: std::sync::Once = std::sync::Once::new();
        ONCE.call_once(|| {
            if let Some(delegate) = webview.navigationDelegate() {
                let class = AsRef::<AnyObject>::as_ref(&*delegate).class();
                let name = sel!(webView:decidePolicyForNavigationAction:decisionHandler:);
                if let Some(method) = class.instance_method(name) {
                    let _ = DECIDE.set(method.implementation());
                    method.set_implementation(std::mem::transmute::<Decide, Imp>(decide_policy));
                    KNOWS_FRAMES.store(true, Ordering::Relaxed);
                }
            }
            if let Some(delegate) = webview.UIDelegate() {
                let class = AsRef::<AnyObject>::as_ref(&*delegate).class();
                mac::add_method(
                    class,
                    sel!(webView:runJavaScriptAlertPanelWithMessage:initiatedByFrame:completionHandler:),
                    std::mem::transmute::<extern "C-unwind" fn(_, _, _, _, _, _), Imp>(run_alert),
                    c"v@:@@@@?",
                );
                mac::add_method(
                    class,
                    sel!(webView:runJavaScriptConfirmPanelWithMessage:initiatedByFrame:completionHandler:),
                    std::mem::transmute::<extern "C-unwind" fn(_, _, _, _, _, _), Imp>(run_confirm),
                    c"v@:@@@@?",
                );
            }
            mac::add_method(
                webview.class(),
                sel!(willOpenMenu:withEvent:),
                std::mem::transmute::<extern "C-unwind" fn(_, _, _, _), Imp>(will_open_menu),
                c"v@:@@",
            );
        });
        // WebKit looks up what a delegate can do when it's set
        if let Some(delegate) = webview.UIDelegate() {
            webview.setUIDelegate(None);
            webview.setUIDelegate(Some(&delegate));
        }
    }
}

/// Keeps the window on the app, and sends everything else to the browser.
unsafe extern "C-unwind" fn decide_policy(
    this: &AnyObject,
    name: Sel,
    webview: &WKWebView,
    action: &WKNavigationAction,
    decide: &Block<dyn Fn(WKNavigationActionPolicy)>,
) {
    unsafe {
        // no target is a new window, which `on_new_window` takes care of
        let is_page = action
            .targetFrame()
            .is_some_and(|frame| frame.isMainFrame());
        if is_page {
            let url = action
                .request()
                .URL()
                .and_then(|url| url.absoluteString())
                .map(|url| url.to_string())
                .unwrap_or_default();
            if !links::is_app(&url) {
                // an embed that tries to replace the window needs a click for it
                let is_asked_for = action.navigationType() == WKNavigationType::LinkActivated
                    || action
                        .sourceFrame()
                        .is_some_and(|frame| frame.isMainFrame());
                if is_asked_for {
                    let _ = links::open(&url);
                }
                decide.call((WKNavigationActionPolicy::Cancel,));
                return;
            }
        }
        match DECIDE.get() {
            Some(imp) => {
                let original = std::mem::transmute::<Imp, Decide>(*imp);
                original(this, name, webview, action, decide);
            }
            None => decide.call((WKNavigationActionPolicy::Cancel,)),
        }
    }
}

/// `alert()`, which does nothing in a web view unless the app draws it.
extern "C-unwind" fn run_alert(
    _: &AnyObject,
    _: Sel,
    webview: &WKWebView,
    message: &NSString,
    _: &WKFrameInfo,
    done: &Block<dyn Fn()>,
) {
    let done = done.copy();
    panel(webview, message, &["OK"], move |_| done.call(()));
}

/// `confirm()`, which would always say no.
extern "C-unwind" fn run_confirm(
    _: &AnyObject,
    _: Sel,
    webview: &WKWebView,
    message: &NSString,
    _: &WKFrameInfo,
    done: &Block<dyn Fn(Bool)>,
) {
    let done: RcBlock<dyn Fn(Bool)> = done.copy();
    panel(webview, message, &["OK", "Cancel"], move |yes| {
        done.call((Bool::new(yes),));
    });
}

fn panel(
    webview: &WKWebView,
    message: &NSString,
    buttons: &[&str],
    answer: impl Fn(bool) + 'static,
) {
    let Some(mtm) = MainThreadMarker::new() else {
        return answer(false);
    };
    // the first sentence or paragraph is the question, the rest explains it
    let message = message.to_string();
    let (title, text) = message
        .split_once("\n\n")
        .or_else(|| {
            let end = message.find("? ")? + 1;
            Some((&message[..end], message[end..].trim_start()))
        })
        .unwrap_or((&message, ""));
    mac::ask(
        webview.window().as_deref(),
        title,
        text,
        buttons,
        mtm,
        answer,
    );
}

/// What a browser offers in a context menu and an app doesn't. Cut, copy, paste,
/// spelling and looking things up stay.
const NOT_IN_AN_APP: &[&str] = &[
    "WKMenuItemIdentifierReload",
    "WKMenuItemIdentifierGoBack",
    "WKMenuItemIdentifierGoForward",
    "WKMenuItemIdentifierOpenLinkInNewWindow",
    "WKMenuItemIdentifierOpenFrameInNewWindow",
    "WKMenuItemIdentifierOpenImageInNewWindow",
    "WKMenuItemIdentifierOpenMediaInNewWindow",
    "WKMenuItemIdentifierDownloadImage",
    "WKMenuItemIdentifierDownloadLinkedFile",
    "WKMenuItemIdentifierDownloadMedia",
];

extern "C-unwind" fn will_open_menu(this: &NSView, _: Sel, menu: &NSMenu, event: &NSEvent) {
    // SAFETY: what the class did before this method was added to it
    unsafe {
        let superclass: &AnyClass = WKWebView::class();
        let _: () = msg_send![super(this, superclass), willOpenMenu: menu, withEvent: event];
    }
    for item in menu.itemArray() {
        if item
            .identifier()
            .is_some_and(|name| NOT_IN_AN_APP.contains(&name.to_string().as_str()))
        {
            menu.removeItem(&item);
        }
    }
    // a line needs something on both sides
    let mut after_line = true;
    for item in menu.itemArray() {
        if item.isSeparatorItem() && after_line {
            menu.removeItem(&item);
        } else {
            after_line = item.isSeparatorItem();
        }
    }
    if let Some(last) = menu.itemArray().lastObject()
        && last.isSeparatorItem()
    {
        menu.removeItem(&last);
    }
}

/// Asks how to print the page, as a sheet.
pub fn print(webview: &PlatformWebview, landscape: bool) {
    // SAFETY: this is the web view, and Tauri calls this on the main thread
    let Some(webview) = (unsafe { webview.inner().cast::<WKWebView>().as_ref() }) else {
        return;
    };
    let Some(window) = webview.window() else {
        return;
    };
    // a copy, so that the next print doesn't start out turned
    let info = NSPrintInfo::new();
    info.setOrientation(if landscape {
        NSPaperOrientation::Landscape
    } else {
        NSPaperOrientation::Portrait
    });
    info.setTopMargin(0.);
    info.setRightMargin(0.);
    info.setBottomMargin(0.);
    info.setLeftMargin(0.);
    unsafe {
        let operation = webview.printOperationWithPrintInfo(&info);
        operation.setCanSpawnSeparateThread(true);
        if let Some(view) = operation.view() {
            // WebKit leaves it empty, and nothing would come out
            view.setFrame(webview.bounds());
        }
        operation.runOperationModalForWindow_delegate_didRunSelector_contextInfo(
            &window,
            None,
            None,
            std::ptr::null_mut(),
        );
    }
}
