//! One thread owns the drawings. It opens them while the window is still being
//! made, and runs the `store_*` commands of all windows one after the other, in
//! the order they came in: an older write can never land on top of a newer one.

use std::{
    path::PathBuf,
    sync::mpsc::{Receiver, Sender, channel},
    time::Duration,
};

use serde::Deserialize;
use tauri::{
    Runtime,
    ipc::{Invoke, InvokeBody, Response},
};

use crate::{
    store::{BoardVersion, ElementRecord, Error, SetAside, Store},
    trace,
};

pub struct Db {
    /// the store, or why there is none
    store: Result<Store, String>,
    set_aside: Option<SetAside>,
    /// tells the user, once, that the file turned out to be damaged
    on_damage: Option<Box<dyn FnOnce() + Send>>,
}

type Job = Box<dyn FnOnce(&mut Db) + Send>;

/// The end of the queue the rest of the app holds.
pub struct Queue(Sender<Job>);

/// What there is to say about opening the drawings.
pub enum Trouble {
    SetAside(SetAside),
    CantOpen(String),
}

impl Queue {
    pub fn open(dir: PathBuf) -> std::io::Result<Self> {
        let (jobs, queue) = channel::<Job>();
        std::thread::Builder::new()
            .name("drawings".into())
            .spawn(move || run(dir, queue))?;
        Ok(Queue(jobs))
    }

    /// `false` if the thread is gone, which only happens while quitting.
    fn run(&self, job: impl FnOnce(&mut Db) + Send + 'static) -> bool {
        self.0.send(Box::new(job)).is_ok()
    }

    /// Calls `tell` once the file has been opened, if something was wrong, and
    /// `on_damage` if that shows later.
    pub fn watch(
        &self,
        tell: impl FnOnce(Trouble) + Send + 'static,
        on_damage: impl FnOnce() + Send + 'static,
    ) {
        self.run(move |db| {
            db.on_damage = Some(Box::new(on_damage));
            if let Err(message) = &db.store {
                tell(Trouble::CantOpen(message.clone()));
            } else if let Some(set_aside) = db.set_aside.take() {
                tell(Trouble::SetAside(set_aside));
            }
        });
    }

    pub fn answer<R: Runtime>(&self, invoke: Invoke<R>) {
        self.run(move |db| {
            let Invoke {
                message, resolver, ..
            } = invoke;
            let answer = db.answer(message.command(), message.payload());
            resolver.respond(answer.map_err(Into::into));
        });
    }

    /// Finishes what's in the queue and closes the file.
    pub fn close(&self) {
        let (done, closed) = channel();
        let queued = self.run(move |db| {
            let store = std::mem::replace(&mut db.store, Err("Dyldraw is quitting".to_owned()));
            if let Ok(store) = store {
                store.close();
            }
            let _ = done.send(());
        });
        if queued {
            // a disk that takes longer than this isn't coming back, and what was
            // written is safe in the log
            let _ = closed.recv_timeout(Duration::from_secs(5));
        }
    }
}

fn run(dir: PathBuf, queue: Receiver<Job>) {
    let mut db = match Store::open(&dir) {
        Ok((store, set_aside)) => Db {
            store: Ok(store),
            set_aside,
            on_damage: None,
        },
        Err(error) => Db {
            store: Err(error.to_string()),
            set_aside: None,
            on_damage: None,
        },
    };
    trace::mark("db ready");
    for job in queue {
        job(&mut db);
    }
}

#[derive(Deserialize)]
struct PutBoards {
    boards: Vec<(String, String)>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Board {
    board_id: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct WriteElements<'a> {
    board_id: String,
    #[serde(borrow)]
    records: Vec<ElementRecord<'a>>,
    cursor: Option<serde_json::Number>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct DeleteElements {
    board_id: String,
    ids: Vec<String>,
}

#[derive(Deserialize)]
struct PutVersion {
    version: BoardVersion,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct DeleteVersions {
    board_id: String,
    times: Vec<i64>,
}

#[derive(Deserialize)]
struct Key {
    key: String,
}

#[derive(Deserialize)]
struct SetKey {
    key: String,
    value: String,
}

#[derive(Deserialize)]
struct Ids {
    ids: Vec<String>,
}

#[derive(Deserialize)]
struct PutFile<'a> {
    id: String,
    /// a whole picture, so it isn't copied
    #[serde(borrow)]
    json: std::borrow::Cow<'a, str>,
}

fn args<'a, T: Deserialize<'a>>(body: &'a InvokeBody) -> Result<T, String> {
    match body {
        InvokeBody::Json(json) => T::deserialize(json).map_err(|error| error.to_string()),
        InvokeBody::Raw(_) => Err("Expected JSON".to_owned()),
    }
}

fn json(value: impl serde::Serialize) -> crate::store::Result<String> {
    serde_json::to_string(&value).map_err(|error| Error::Invalid(error.to_string()))
}

impl Db {
    fn answer(&mut self, command: &str, body: &InvokeBody) -> Result<Response, String> {
        let store = self.store.as_mut().map_err(|message| message.clone())?;
        // a request that makes no sense is an `Err` in here already, so what's
        // left in `result` comes from SQLite
        let result = match command {
            "store_load_boards" => store.load_boards(),
            "store_put_boards" => done(store.put_boards(&args::<PutBoards>(body)?.boards)),
            "store_delete_board" => done(store.delete_board(&args::<Board>(body)?.board_id)),
            "store_load_scene" => store.load_scene(&args::<Board>(body)?.board_id),
            "store_write_elements" => {
                let args: WriteElements = args(body)?;
                done(store.write_elements(&args.board_id, &args.records, args.cursor.as_ref()))
            }
            "store_delete_elements" => {
                let args: DeleteElements = args(body)?;
                done(store.delete_elements(&args.board_id, &args.ids))
            }
            "store_texts" => store.texts().and_then(json),
            "store_file_ids" => store.file_ids().and_then(json),
            "store_list_versions" => store
                .list_versions(&args::<Board>(body)?.board_id)
                .and_then(json),
            "store_put_version" => done(store.put_version(&args::<PutVersion>(body)?.version)),
            "store_delete_versions" => {
                let args: DeleteVersions = args(body)?;
                done(store.delete_versions(&args.board_id, &args.times))
            }
            "store_kv_get" => store.kv_get(&args::<Key>(body)?.key),
            "store_kv_set" => {
                let args: SetKey = args(body)?;
                done(store.kv_set(&args.key, &args.value))
            }
            "store_files_get" => store.files_get(&args::<Ids>(body)?.ids),
            "store_files_put" => {
                let args: PutFile = args(body)?;
                done(store.files_put(&args.id, &args.json))
            }
            "store_files_list" => store.files_list().and_then(json),
            "store_files_delete" => done(store.files_delete(&args::<Ids>(body)?.ids)),
            _ => return Err(format!("There is no command {command}")),
        };
        result.map(Response::new).map_err(|error| {
            if error.is_damage() {
                store.check_on_next_start();
                if let Some(tell) = self.on_damage.take() {
                    tell();
                }
            }
            error.to_string()
        })
    }
}

fn done(result: crate::store::Result<()>) -> crate::store::Result<String> {
    result.map(|()| "null".to_owned())
}
