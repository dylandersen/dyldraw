//! `DYLDRAW_TRACE=1` prints how long after the start of the process something
//! happened.

use std::{
    sync::OnceLock,
    time::{Duration, SystemTime, UNIX_EPOCH},
};

static START: OnceLock<Option<SystemTime>> = OnceLock::new();

pub fn start() {
    let traced = std::env::var_os("DYLDRAW_TRACE").is_some_and(|value| value == "1");
    let _ = START.set(traced.then(process_start));
    mark("main");
}

pub fn mark(name: &str) {
    if let Some(Some(start)) = START.get() {
        let ms = start.elapsed().unwrap_or_default().as_secs_f64() * 1000.0;
        eprintln!("[dyldraw] {ms:7.1} ms  {name}");
    }
}

/// When the system started the process, which is before `main`: loading the
/// app's code counts, too.
fn process_start() -> SystemTime {
    // SAFETY: plain data that the call below fills in, up to the size it's told
    let mut info: libc::proc_bsdinfo = unsafe { std::mem::zeroed() };
    let size = size_of::<libc::proc_bsdinfo>() as libc::c_int;
    let written = unsafe {
        libc::proc_pidinfo(
            libc::getpid(),
            libc::PROC_PIDTBSDINFO,
            0,
            (&raw mut info).cast(),
            size,
        )
    };
    if written == size {
        UNIX_EPOCH
            + Duration::from_secs(info.pbi_start_tvsec)
            + Duration::from_micros(info.pbi_start_tvusec)
    } else {
        SystemTime::now()
    }
}
