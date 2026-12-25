//! Google doesn't sign anybody in inside a web view, so that part happens in
//! the default browser. dyldraw.com sends the answer to a listener that only
//! this Mac can reach, for as long as it takes. Nothing in here may be logged:
//! the tokens are in the address of the request.

use std::{
    io::{self, Read, Write},
    net::{Ipv4Addr, TcpListener, TcpStream},
    sync::{
        Arc, Mutex, PoisonError,
        atomic::{AtomicBool, AtomicUsize, Ordering},
        mpsc::{Sender, channel},
    },
    time::{Duration, Instant},
};

use base64::{Engine, engine::general_purpose::URL_SAFE_NO_PAD};
use serde::Serialize;
use tauri::Url;

use crate::links;

pub const PATIENCE: Duration = Duration::from_secs(5 * 60);
/// how long the last page can still be fetched
const DONE_FOR: Duration = Duration::from_secs(10);
const READ_FOR: Duration = Duration::from_secs(3);
const MAX_REQUEST: usize = 16 * 1024;
const MAX_CONNECTIONS: usize = 16;

const DONE_PAGE: &str = "<!doctype html><html lang=\"en\"><meta charset=\"utf-8\">\
<meta name=\"viewport\" content=\"width=device-width\"><title>Dyldraw</title><style>\
:root{color-scheme:light dark}\
body{margin:0;min-height:100vh;display:grid;place-items:center;\
font:600 20px/1.4 system-ui;color:#182433;background:#fff}\
@media(prefers-color-scheme:dark){body{color:#e6eef7;background:#121212}}\
</style><p>You\u{2019}re signed in. Go back to Dyldraw.</p></html>";

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
#[cfg_attr(test, derive(Debug, PartialEq))]
pub struct Tokens {
    id_token: String,
    access_token: Option<String>,
}

/// What the command rejects with.
#[derive(Debug, PartialEq)]
pub enum Failure {
    Canceled,
    Timeout,
    Io(String),
}

impl From<Failure> for String {
    fn from(failure: Failure) -> Self {
        match failure {
            Failure::Canceled => "canceled".to_owned(),
            Failure::Timeout => "timeout".to_owned(),
            Failure::Io(message) => message,
        }
    }
}

impl From<io::Error> for Failure {
    fn from(error: io::Error) -> Self {
        Failure::Io(error.to_string())
    }
}

/// There's one sign-in at a time. Starting another gives up the one before,
/// whose tab may be closed already.
#[derive(Default)]
pub struct SignIn(Mutex<Option<Arc<AtomicBool>>>);

impl SignIn {
    pub fn begin(&self) -> Arc<AtomicBool> {
        let canceled = Arc::new(AtomicBool::new(false));
        self.replace(Some(canceled.clone()));
        canceled
    }

    pub fn cancel(&self) {
        self.replace(None);
    }

    fn replace(&self, next: Option<Arc<AtomicBool>>) {
        let mut current = self.0.lock().unwrap_or_else(PoisonError::into_inner);
        if let Some(previous) = std::mem::replace(&mut *current, next) {
            previous.store(true, Ordering::Relaxed);
        }
    }
}

pub struct Listener {
    tcp: TcpListener,
    port: u16,
    state: String,
}

impl Listener {
    pub fn bind() -> io::Result<Self> {
        let tcp = TcpListener::bind((Ipv4Addr::LOCALHOST, 0))?;
        tcp.set_nonblocking(true)?;
        let port = tcp.local_addr()?.port();
        let mut random = [0; 32];
        getrandom::fill(&mut random).map_err(io::Error::other)?;
        Ok(Listener {
            tcp,
            port,
            state: URL_SAFE_NO_PAD.encode(random),
        })
    }

    /// The page to open in the browser.
    pub fn address(&self) -> String {
        format!(
            "{}/?mac-sign-in={}.{}",
            links::WEBSITE,
            self.port,
            self.state
        )
    }

    /// Waits for the tokens. Whatever else comes in is answered and forgotten.
    pub fn wait(self, patience: Duration, canceled: &AtomicBool) -> Result<Tokens, Failure> {
        let deadline = Instant::now() + patience;
        let (found, tokens) = channel();
        let server = Arc::new(Server {
            port: self.port,
            state: self.state,
            open: AtomicUsize::new(0),
        });
        loop {
            accept(&self.tcp, &server, &found)?;
            if let Ok(tokens) = tokens.try_recv() {
                // the browser is on its way to the page that says it worked
                std::thread::spawn(move || {
                    let until = Instant::now() + DONE_FOR;
                    while Instant::now() < until && accept(&self.tcp, &server, &found).is_ok() {
                        std::thread::sleep(Duration::from_millis(20));
                    }
                });
                return Ok(tokens);
            }
            if canceled.load(Ordering::Relaxed) {
                return Err(Failure::Canceled);
            }
            if Instant::now() >= deadline {
                return Err(Failure::Timeout);
            }
            std::thread::sleep(Duration::from_millis(20));
        }
    }
}

struct Server {
    port: u16,
    state: String,
    open: AtomicUsize,
}

/// Takes the connections that are waiting. Each gets a thread, as browsers open
/// some that they don't use and those would hold up the one that matters.
fn accept(tcp: &TcpListener, server: &Arc<Server>, found: &Sender<Tokens>) -> io::Result<()> {
    loop {
        let stream = match tcp.accept() {
            Ok((stream, _)) => stream,
            Err(error) if error.kind() == io::ErrorKind::WouldBlock => return Ok(()),
            // the other side hung up before we got to it
            Err(error) if error.kind() == io::ErrorKind::ConnectionAborted => continue,
            Err(error) if error.kind() == io::ErrorKind::Interrupted => continue,
            Err(error) => return Err(error),
        };
        if server.open.fetch_add(1, Ordering::AcqRel) >= MAX_CONNECTIONS {
            server.open.fetch_sub(1, Ordering::AcqRel);
            continue;
        }
        let (server, found) = (server.clone(), found.clone());
        std::thread::spawn(move || {
            // a browser that hangs up is no problem of ours
            let _ = serve(stream, &server, &found);
            server.open.fetch_sub(1, Ordering::AcqRel);
        });
    }
}

fn serve(mut stream: TcpStream, server: &Server, found: &Sender<Tokens>) -> io::Result<()> {
    stream.set_nonblocking(false)?;
    stream.set_write_timeout(Some(READ_FOR))?;
    let Some(request) = read_request(&mut stream)? else {
        return respond(&mut stream, "400 Bad Request", "", "");
    };
    match answer(&request, server) {
        Answer::Tokens(tokens) => {
            // The redirect takes the tokens out of the history of the browser
            let sent = respond(&mut stream, "303 See Other", "Location: /done\r\n", "");
            let _ = found.send(tokens);
            sent
        }
        Answer::Done => respond(
            &mut stream,
            "200 OK",
            "Content-Type: text/html; charset=utf-8\r\n",
            DONE_PAGE,
        ),
        Answer::Nothing => respond(&mut stream, "404 Not Found", "", ""),
    }
}

/// Up to the end of the headers, or `None` if it isn't a request.
fn read_request(stream: &mut TcpStream) -> io::Result<Option<String>> {
    let deadline = Instant::now() + READ_FOR;
    let mut request = Vec::new();
    let mut chunk = [0; 2048];
    loop {
        let left = deadline.saturating_duration_since(Instant::now());
        if left.is_zero() {
            return Ok(None);
        }
        stream.set_read_timeout(Some(left))?;
        let read = stream.read(&mut chunk)?;
        request.extend_from_slice(&chunk[..read]);
        if request.windows(4).any(|end| end == b"\r\n\r\n") {
            return Ok(String::from_utf8(request).ok());
        }
        if read == 0 || request.len() > MAX_REQUEST {
            return Ok(None);
        }
    }
}

enum Answer {
    Tokens(Tokens),
    Done,
    Nothing,
}

fn answer(request: &str, server: &Server) -> Answer {
    let mut lines = request.split("\r\n");
    let mut start = lines.next().unwrap_or_default().split(' ');
    let (Some("GET"), Some(target)) = (start.next(), start.next()) else {
        return Answer::Nothing;
    };
    // a page that points its own domain at 127.0.0.1 has another host
    let here = format!("127.0.0.1:{}", server.port);
    let is_here = lines.any(|line| {
        line.split_once(':')
            .is_some_and(|(name, value)| name.eq_ignore_ascii_case("host") && value.trim() == here)
    });
    if !is_here || !target.starts_with('/') {
        return Answer::Nothing;
    }
    let Ok(url) = Url::parse(&format!("http://{here}{target}")) else {
        return Answer::Nothing;
    };
    match url.path() {
        "/done" => Answer::Done,
        "/" => {
            let value = |name: &str| {
                url.query_pairs()
                    .find(|(key, value)| key == name && !value.is_empty())
                    .map(|(_, value)| value.into_owned())
            };
            let state = value("state").unwrap_or_default();
            match value("id_token") {
                Some(id_token) if is_same(state.as_bytes(), server.state.as_bytes()) => {
                    Answer::Tokens(Tokens {
                        id_token,
                        access_token: value("access_token"),
                    })
                }
                _ => Answer::Nothing,
            }
        }
        _ => Answer::Nothing,
    }
}

/// Takes the same time wherever the first difference is.
fn is_same(a: &[u8], b: &[u8]) -> bool {
    a.len() == b.len()
        && std::hint::black_box(a.iter().zip(b).fold(0, |diff, (a, b)| diff | (a ^ b))) == 0
}

fn respond(stream: &mut TcpStream, status: &str, headers: &str, body: &str) -> io::Result<()> {
    write!(
        stream,
        "HTTP/1.1 {status}\r\n{headers}Content-Length: {}\r\nConnection: close\r\n\
         Cache-Control: no-store\r\nReferrer-Policy: no-referrer\r\n\
         X-Content-Type-Options: nosniff\r\n\
         Content-Security-Policy: default-src 'none'; style-src 'unsafe-inline'\r\n\r\n{body}",
        body.len()
    )?;
    stream.flush()
}

#[cfg(test)]
mod tests {
    use std::thread::JoinHandle;

    use super::*;

    struct Running {
        port: u16,
        state: String,
        canceled: Arc<AtomicBool>,
        result: JoinHandle<Result<Tokens, Failure>>,
    }

    fn start(patience: Duration) -> Running {
        let listener = Listener::bind().unwrap();
        assert!(listener.tcp.local_addr().unwrap().ip().is_loopback());
        let canceled = Arc::new(AtomicBool::new(false));
        Running {
            port: listener.port,
            state: listener.state.clone(),
            canceled: canceled.clone(),
            result: std::thread::spawn(move || listener.wait(patience, &canceled)),
        }
    }

    fn send(port: u16, bytes: &[u8]) -> String {
        let mut stream = TcpStream::connect((Ipv4Addr::LOCALHOST, port)).unwrap();
        stream.write_all(bytes).unwrap();
        let mut response = String::new();
        let _ = stream.read_to_string(&mut response);
        response
    }

    fn get(port: u16, target: &str) -> String {
        send(
            port,
            format!("GET {target} HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\n\r\n").as_bytes(),
        )
    }

    #[test]
    fn the_address_has_the_port_and_the_state() {
        let listener = Listener::bind().unwrap();
        assert_eq!(listener.state.len(), 43);
        assert_eq!(
            listener.address(),
            format!(
                "https://dyldraw.com/?mac-sign-in={}.{}",
                listener.port, listener.state
            )
        );
        assert_ne!(listener.state, Listener::bind().unwrap().state);
    }

    #[test]
    fn tokens_arrive_and_leave_the_address() {
        let running = start(PATIENCE);
        let response = get(
            running.port,
            &format!("/?state={}&id_token=a.b%2Bc&access_token=d", running.state),
        );
        assert!(response.starts_with("HTTP/1.1 303 "), "{response}");
        assert!(response.contains("\r\nLocation: /done\r\n"));
        assert!(!response.contains("a.b"));
        assert_eq!(
            running.result.join().unwrap(),
            Ok(Tokens {
                id_token: "a.b+c".into(),
                access_token: Some("d".into())
            })
        );
        let page = get(running.port, "/done");
        assert!(page.starts_with("HTTP/1.1 200 "), "{page}");
        assert!(page.contains("Go back to Dyldraw."));
    }

    #[test]
    fn wrong_requests_are_ignored() {
        let running = start(PATIENCE);
        let (port, state) = (running.port, &running.state);
        // a connection that never says anything doesn't hold up the others
        let _silent = TcpStream::connect((Ipv4Addr::LOCALHOST, port)).unwrap();

        let wrong = format!("{}A", &state[..42]);
        for target in [
            "/".to_owned(),
            "/?id_token=x".to_owned(),
            "/?state=&id_token=x".to_owned(),
            format!("/?state={wrong}&id_token=x"),
            format!("/?state={state}x&id_token=x"),
            format!("/?state={state}"),
            format!("/?state={state}&id_token="),
            format!("/other?state={state}&id_token=x"),
            "/favicon.ico".to_owned(),
        ] {
            // one in 64 states ends in the letter tried above
            if target.contains(&wrong) && &wrong == state {
                continue;
            }
            let response = get(port, &target);
            assert!(
                response.starts_with("HTTP/1.1 404 "),
                "{target}: {response}"
            );
        }
        let good = format!("/?state={state}&id_token=x");
        for request in [
            format!("POST {good} HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\n\r\n"),
            format!("GET {good} HTTP/1.1\r\nHost: evil.example:{port}\r\n\r\n"),
            format!("GET {good} HTTP/1.1\r\n\r\n"),
        ] {
            assert!(send(port, request.as_bytes()).starts_with("HTTP/1.1 404 "));
        }
        send(port, b"\x16\x03\x01\xff\xfe\r\n\r\n");
        send(port, &vec![b'a'; MAX_REQUEST + 4096]);
        assert!(!running.result.is_finished());

        get(port, &good);
        assert_eq!(
            running.result.join().unwrap(),
            Ok(Tokens {
                id_token: "x".into(),
                access_token: None
            })
        );
    }

    #[test]
    fn it_gives_up() {
        let running = start(Duration::from_millis(100));
        assert_eq!(running.result.join().unwrap(), Err(Failure::Timeout));

        let running = start(PATIENCE);
        running.canceled.store(true, Ordering::Relaxed);
        assert_eq!(running.result.join().unwrap(), Err(Failure::Canceled));
    }

    #[test]
    fn a_new_sign_in_replaces_the_one_before() {
        let sign_in = SignIn::default();
        let first = sign_in.begin();
        let second = sign_in.begin();
        assert!(first.load(Ordering::Relaxed));
        assert!(!second.load(Ordering::Relaxed));
        sign_in.cancel();
        assert!(second.load(Ordering::Relaxed));
    }
}
