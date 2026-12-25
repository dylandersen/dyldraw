//! What Tauri has no word for: quitting only once everything is written, the
//! menu of the Dock icon, and alerts. All of it runs on the main thread.

use std::{ffi::CStr, sync::OnceLock};

use block2::RcBlock;
use objc2::{
    ClassType, MainThreadMarker, define_class, ffi, msg_send,
    rc::{Allocated, Retained},
    runtime::{AnyClass, AnyObject, Imp, NSObject, Sel},
    sel,
};
use objc2_app_kit::{
    NSAlert, NSAlertFirstButtonReturn, NSAppearanceNameAqua, NSAppearanceNameDarkAqua,
    NSApplication, NSApplicationTerminateReply, NSMenu, NSPasteboard, NSPasteboardTypeString,
    NSWindow,
};
use objc2_foundation::{NSArray, NSString, ns_string};
use tauri::{AppHandle, WebviewWindow};

use crate::windows;

static APP: OnceLock<AppHandle> = OnceLock::new();

/// Adds to the app's delegate, which belongs to Tauri's window library. It has
/// neither of these methods; if it gets them one day, its own win.
pub fn extend_delegate(app: &AppHandle, mtm: MainThreadMarker) {
    let _ = APP.set(app.clone());
    let application = NSApplication::sharedApplication(mtm);
    let Some(delegate) = application.delegate() else {
        return;
    };
    let class = AsRef::<AnyObject>::as_ref(&*delegate).class();
    // SAFETY: the functions take and return what the type strings say, which is
    // what AppKit calls these methods with
    unsafe {
        add_method(
            class,
            sel!(applicationShouldTerminate:),
            std::mem::transmute::<extern "C-unwind" fn(_, _, _) -> _, Imp>(should_terminate),
            c"Q@:@",
        );
        add_method(
            class,
            sel!(applicationDockMenu:),
            std::mem::transmute::<extern "C-unwind" fn(_, _, _) -> _, Imp>(dock_menu),
            c"@@:@",
        );
    }
    // AppKit asks a delegate only once what it can do
    application.setDelegate(None);
    application.setDelegate(Some(&delegate));
    NSWindow::setAllowsAutomaticWindowTabbing(false, mtm);
}

/// `false` if the class has a method of that name already.
///
/// # Safety
/// `imp` must be a function that fits `types`.
pub unsafe fn add_method(class: &AnyClass, name: Sel, imp: Imp, types: &CStr) -> bool {
    unsafe {
        ffi::class_addMethod(
            std::ptr::from_ref(class).cast_mut(),
            name,
            imp,
            types.as_ptr(),
        )
        .as_bool()
    }
}

/// Every way to quit ends up here: the menu, the Dock, logging out, shutting
/// down. The system waits for `replyToApplicationShouldTerminate:`.
extern "C-unwind" fn should_terminate(
    _: &AnyObject,
    _: Sel,
    _: *mut NSApplication,
) -> NSApplicationTerminateReply {
    match APP.get() {
        Some(app) if windows::flush_before_quitting(app) => {
            NSApplicationTerminateReply::TerminateLater
        }
        _ => NSApplicationTerminateReply::TerminateNow,
    }
}

/// Quits for real, after `TerminateLater`.
pub fn finish_quitting(mtm: MainThreadMarker) {
    NSApplication::sharedApplication(mtm).replyToApplicationShouldTerminate(true);
}

define_class!(
    #[unsafe(super(NSObject))]
    #[name = "DyldrawDockMenu"]
    struct DockTarget;

    impl DockTarget {
        #[unsafe(method(newBoard:))]
        fn new_board(&self, _: Option<&AnyObject>) {
            if let Some(app) = APP.get() {
                windows::send_menu(app, "new-board");
            }
        }

        #[unsafe(method(newWindow:))]
        fn new_window(&self, _: Option<&AnyObject>) {
            if let Some(app) = APP.get() {
                windows::open_another(app, None);
            }
        }
    }
);

extern "C-unwind" fn dock_menu(_: &AnyObject, _: Sel, _: *mut NSApplication) -> *mut NSMenu {
    let Some(mtm) = MainThreadMarker::new() else {
        return std::ptr::null_mut();
    };
    thread_local! {
        // a menu item doesn't keep its target alive
        static TARGET: Retained<DockTarget> = {
            let target: Allocated<DockTarget> = unsafe { msg_send![DockTarget::class(), alloc] };
            unsafe { msg_send![target, init] }
        };
    }
    let menu = NSMenu::new(mtm);
    TARGET.with(|target| {
        for (title, action) in [
            (ns_string!("New board"), sel!(newBoard:)),
            (ns_string!("New window"), sel!(newWindow:)),
        ] {
            // SAFETY: the target has both methods
            unsafe {
                let item =
                    menu.addItemWithTitle_action_keyEquivalent(title, Some(action), ns_string!(""));
                item.setTarget(Some(target));
            }
        }
    });
    Retained::autorelease_ptr(menu)
}

pub fn is_dark(mtm: MainThreadMarker) -> bool {
    // SAFETY: constants of AppKit
    let (light, dark) = unsafe { (NSAppearanceNameAqua, NSAppearanceNameDarkAqua) };
    NSApplication::sharedApplication(mtm)
        .effectiveAppearance()
        .bestMatchFromAppearancesWithNames(&NSArray::from_slice(&[light, dark]))
        .is_some_and(|name| &*name == dark)
}

/// The text on the clipboard, if that's what is on it.
pub fn clipboard_text() -> Option<String> {
    // SAFETY: a constant of AppKit
    let kind = unsafe { NSPasteboardTypeString };
    NSPasteboard::generalPasteboard()
        .stringForType(kind)
        .map(|text| text.to_string())
}

/// The AppKit window behind it. Only for the main thread.
pub fn ns_window(window: &WebviewWindow, _: MainThreadMarker) -> Option<Retained<NSWindow>> {
    let pointer = window.ns_window().ok()?;
    // SAFETY: Tauri gives out a pointer to the living window, and it can't go
    // away while the main thread is here
    unsafe { Retained::retain(pointer.cast()) }
}

/// Says something, as a sheet if there's a window for it.
pub fn alert(window: Option<&NSWindow>, title: &str, text: &str, mtm: MainThreadMarker) {
    ask(window, title, text, &["OK"], mtm, |_| {});
}

/// Calls `answer` with whether the first button was pressed.
pub fn ask(
    window: Option<&NSWindow>,
    title: &str,
    text: &str,
    buttons: &[&str],
    mtm: MainThreadMarker,
    answer: impl Fn(bool) + 'static,
) {
    let alert = NSAlert::new(mtm);
    alert.setMessageText(&NSString::from_str(title));
    alert.setInformativeText(&NSString::from_str(text));
    for button in buttons {
        alert.addButtonWithTitle(&NSString::from_str(button));
    }
    match window.filter(|window| window.isVisible()) {
        Some(window) => {
            let done = RcBlock::new(move |response| {
                answer(response == NSAlertFirstButtonReturn);
            });
            alert.beginSheetModalForWindow_completionHandler(window, Some(&done));
        }
        None => answer(alert.runModal() == NSAlertFirstButtonReturn),
    }
}
