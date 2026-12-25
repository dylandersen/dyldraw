//! Keeps the close, minimize and zoom buttons in the row of the app's own.
//!
//! The system puts them back whenever it lays out the title bar: when the theme
//! changes, or the title, the focus, the size. Tauri only notices some of that,
//! so this watches the buttons themselves and moves them again in the same
//! moment, before anything is drawn.

use std::{
    cell::{Cell, RefCell},
    ptr::NonNull,
    rc::Rc,
};

use block2::RcBlock;
use objc2::{
    MainThreadMarker,
    rc::{Retained, Weak},
    runtime::AnyObject,
};
use objc2_app_kit::{
    NSView, NSViewFrameDidChangeNotification, NSWindow, NSWindowButton,
    NSWindowDidExitFullScreenNotification, NSWindowDidResizeNotification,
    NSWindowDidUpdateNotification, NSWindowStyleMask,
};
use objc2_foundation::{
    NSArray, NSNotification, NSNotificationCenter, NSNotificationName, NSPoint, NSRect, NSRunLoop,
    NSRunLoopCommonModes, NSSize,
};

/// The app's buttons are 36px tall and 16px from the edges.
const X: f64 = 16.;
const CENTER: f64 = 34.;

pub fn keep(window: &NSWindow, _: MainThreadMarker) {
    let Some(Parts { buttons, .. }) = Parts::of(window) else {
        return;
    };
    let [close, minimize, _] = buttons.each_ref().map(|button| button.frame().origin);
    let keeper = Rc::new(Keeper {
        window: Weak::new(window),
        bottom: close.y,
        gap: minimize.x - close.x,
        watched: RefCell::default(),
        is_coming_back: Cell::new(false),
    });
    // SAFETY: constants of AppKit
    let changes = unsafe {
        [
            NSWindowDidResizeNotification,
            NSWindowDidExitFullScreenNotification,
            NSWindowDidUpdateNotification,
        ]
    };
    for change in changes {
        keeper.watch(change, window);
    }
    keeper.place();
}

struct Parts {
    /// the title bar, as wide as the window
    container: Retained<NSView>,
    buttons: [Retained<NSView>; 3],
}

impl Parts {
    fn of(window: &NSWindow) -> Option<Self> {
        let button = |kind| {
            Some(Retained::into_super(Retained::into_super(
                window.standardWindowButton(kind)?,
            )))
        };
        let buttons = [
            button(NSWindowButton::CloseButton)?,
            button(NSWindowButton::MiniaturizeButton)?,
            button(NSWindowButton::ZoomButton)?,
        ];
        // SAFETY: only looks at views of a living window
        let container = unsafe { buttons[0].superview()?.superview()? };
        Some(Parts { container, buttons })
    }
}

struct Keeper {
    window: Weak<NSWindow>,
    /// where the system has them: how far above the bottom of the title bar,
    /// and from one to the next
    bottom: f64,
    gap: f64,
    /// kept alive here, so that a new view can't be taken for an old one
    watched: RefCell<Vec<Retained<NSView>>>,
    is_coming_back: Cell<bool>,
}

impl Keeper {
    /// Moves what isn't where it should be. That's announced again, so this has
    /// to change nothing once all is well.
    fn place(self: &Rc<Self>) {
        let Some(window) = self.window.load() else {
            // it's closed, and nothing of it is needed any more
            self.watched.take();
            return;
        };
        let Some(Parts { container, buttons }) = Parts::of(&window) else {
            return;
        };
        for view in std::iter::once(&container).chain(&buttons) {
            self.watch_view(view);
        }
        // the system shows them its own way there, together with the menu bar
        if window.styleMask().contains(NSWindowStyleMask::FullScreen) {
            return;
        }
        // a taller title bar makes room for them further down
        let height = CENTER + self.bottom + buttons[0].frame().size.height / 2.;
        let frame = container.frame();
        let wanted = NSRect {
            origin: NSPoint::new(frame.origin.x, window.frame().size.height - height),
            size: NSSize::new(frame.size.width, height),
        };
        let mut has_moved = frame != wanted;
        if has_moved {
            container.setFrame(wanted);
        }
        for (index, button) in buttons.iter().enumerate() {
            let wanted = NSPoint::new(X + self.gap * index as f64, self.bottom);
            if button.frame().origin != wanted {
                has_moved = true;
                button.setFrameOrigin(wanted);
            }
        }
        if has_moved {
            self.come_back();
        }
    }

    /// The system swaps a button for another one now and then.
    fn watch_view(self: &Rc<Self>, view: &Retained<NSView>) {
        if self.watched.borrow().contains(view) {
            return;
        }
        self.watched.borrow_mut().push(view.clone());
        view.setPostsFrameChangedNotifications(true);
        // SAFETY: a constant of AppKit
        self.watch(unsafe { NSViewFrameDidChangeNotification }, view);
    }

    /// The system tells about a button while it's still busy with it, and what's
    /// done to the last one then doesn't hold. So look again right after.
    fn come_back(self: &Rc<Self>) {
        if !self.is_coming_back.replace(true) {
            let keeper = self.clone();
            let again = RcBlock::new(move || {
                keeper.is_coming_back.set(false);
                keeper.place();
            });
            // SAFETY: this is the main thread's loop, which is where it's needed
            unsafe {
                NSRunLoop::currentRunLoop()
                    .performInModes_block(&NSArray::from_slice(&[NSRunLoopCommonModes]), &again);
            }
        }
    }

    fn watch(self: &Rc<Self>, name: &NSNotificationName, sender: &AnyObject) {
        let keeper = self.clone();
        let changed = RcBlock::new(move |_: NonNull<NSNotification>| keeper.place());
        // SAFETY: windows and views change on the main thread, and the sender
        // is alive now. Once the window is gone there's nothing left to hear
        unsafe {
            NSNotificationCenter::defaultCenter().addObserverForName_object_queue_usingBlock(
                Some(name),
                Some(sender),
                None,
                &changed,
            );
        }
    }
}
