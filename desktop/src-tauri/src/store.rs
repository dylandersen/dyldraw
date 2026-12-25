//! Everything Dyldraw keeps on this Mac, in one SQLite file. Boards, elements
//! and pictures are opaque JSON here: what comes back is what was put in.

use std::{
    collections::BTreeMap,
    fmt,
    fs::{self, File},
    path::{Path, PathBuf},
    time::{SystemTime, UNIX_EPOCH},
};

use base64::{Engine, engine::general_purpose::STANDARD as BASE64};
use rusqlite::{
    Connection, ErrorCode, OpenFlags, OptionalExtension, Row, Transaction, params, params_from_iter,
};
use serde::{Deserialize, Serialize, de::IgnoredAny};

const FILE: &str = "dyldraw.db";
/// what a damaged file is copied into. It only takes the place of the old one
/// once it's complete
const RESCUED_FILE: &str = "dyldraw-rescued.db";
/// left behind when SQLite reports damage while running, so that the next
/// start looks at every page instead of only the first
const CHECK_FILE: &str = "check-drawings";

/// One step per version of the schema; `user_version` counts the steps taken.
/// Never change a step that has shipped, add one.
const MIGRATIONS: &[&str] = &[
    // `json` comes last: SQLite reads a row from the front, so searching text
    // and looking for used pictures skip the big part
    "CREATE TABLE boards (id TEXT PRIMARY KEY, json TEXT NOT NULL) STRICT;
     CREATE TABLE elements (
       board_id TEXT NOT NULL,
       id TEXT NOT NULL,
       acked TEXT,
       file_id TEXT,
       text TEXT,
       json TEXT NOT NULL,
       PRIMARY KEY (board_id, id)
     ) STRICT;
     CREATE INDEX elements_with_text ON elements (board_id, id) WHERE text IS NOT NULL;
     CREATE INDEX elements_with_file ON elements (file_id) WHERE file_id IS NOT NULL;
     CREATE TABLE cursors (board_id TEXT PRIMARY KEY, cursor TEXT NOT NULL) STRICT;
     CREATE TABLE versions (
       board_id TEXT NOT NULL,
       at INTEGER NOT NULL,
       device TEXT NOT NULL,
       count INTEGER NOT NULL,
       label TEXT,
       data BLOB,
       PRIMARY KEY (board_id, at)
     ) STRICT;
     CREATE TABLE kv (key TEXT PRIMARY KEY, json TEXT NOT NULL) STRICT;
     CREATE TABLE files (id TEXT PRIMARY KEY, json TEXT NOT NULL) STRICT;
     -- apart from the pictures, because changing a row writes all of it again
     CREATE TABLE file_uses (id TEXT PRIMARY KEY, at INTEGER NOT NULL) STRICT;",
];

/// What to bring over from a damaged file. Not the cursors: they say up to where
/// a board has everything from the cloud, which isn't true any more.
const TABLES: &[(&str, &[&str])] = &[
    ("boards", &["id", "json"]),
    (
        "elements",
        &["board_id", "id", "acked", "file_id", "text", "json"],
    ),
    (
        "versions",
        &["board_id", "at", "device", "count", "label", "data"],
    ),
    ("kv", &["key", "json"]),
    ("files", &["id", "json"]),
    ("file_uses", &["id", "at"]),
];

#[derive(Debug)]
pub enum Error {
    Sqlite(rusqlite::Error),
    Io(std::io::Error),
    Invalid(String),
}

impl fmt::Display for Error {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Error::Sqlite(error) => error.fmt(f),
            Error::Io(error) => error.fmt(f),
            Error::Invalid(message) => f.write_str(message),
        }
    }
}

impl From<rusqlite::Error> for Error {
    fn from(error: rusqlite::Error) -> Self {
        Error::Sqlite(error)
    }
}

impl From<std::io::Error> for Error {
    fn from(error: std::io::Error) -> Self {
        Error::Io(error)
    }
}

impl Error {
    pub fn is_damage(&self) -> bool {
        matches!(
            self,
            Error::Sqlite(rusqlite::Error::SqliteFailure(error, _))
                if matches!(error.code, ErrorCode::DatabaseCorrupt | ErrorCode::NotADatabase)
        )
    }
}

pub type Result<T> = std::result::Result<T, Error>;

/// The old file was damaged. It's kept in `folder`, and what could still be
/// read is in the new one.
#[derive(Debug, Clone)]
pub struct SetAside {
    pub folder: PathBuf,
    pub boards: usize,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BoardVersion {
    pub board_id: String,
    pub at: i64,
    pub device: String,
    pub count: i64,
    pub label: Option<String>,
    /// base64 on its way to the page, bytes on disk
    pub data: Option<String>,
}

#[derive(Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FileUse {
    pub id: String,
    pub last_retrieved: Option<i64>,
}

/// `[id, elementJson, ackedJson, text, fileId]`
#[derive(Debug, Deserialize)]
pub struct ElementRecord<'a>(
    #[serde(borrow)] pub std::borrow::Cow<'a, str>,
    #[serde(borrow)] pub std::borrow::Cow<'a, str>,
    pub Option<String>,
    pub Option<String>,
    pub Option<String>,
);

pub struct Store {
    db: Connection,
    dir: PathBuf,
}

impl Store {
    /// Opens the drawings in `dir`. A damaged file is moved out of the way and
    /// never deleted; anything else that's wrong (no access, disk full, made by
    /// a newer Dyldraw) is an error, and nothing is touched.
    pub fn open(dir: &Path) -> Result<(Store, Option<SetAside>)> {
        fs::create_dir_all(dir)?;
        // the app was stopped right after the old file had been set aside
        if !dir.join(FILE).exists() && dir.join(RESCUED_FILE).exists() {
            fs::rename(dir.join(RESCUED_FILE), dir.join(FILE))?;
        }
        let check_file = dir.join(CHECK_FILE);
        let thorough = check_file.exists();
        match Self::open_file(dir, FILE, thorough) {
            Ok(store) => {
                if thorough {
                    let _ = fs::remove_file(check_file);
                }
                Ok((store, None))
            }
            Err(error) if error.is_damage() => {
                // if this stops halfway, or there's no room, the old file is
                // still where it was and the next start tries again
                let boards = rescue(dir)?;
                let folder = set_aside(dir)?;
                fs::rename(dir.join(RESCUED_FILE), dir.join(FILE))?;
                let store = Self::open_file(dir, FILE, false)?;
                let _ = fs::remove_file(check_file);
                Ok((store, Some(SetAside { folder, boards })))
            }
            Err(error) => Err(error),
        }
    }

    fn open_file(dir: &Path, name: &str, thorough: bool) -> Result<Store> {
        let mut db = Connection::open(dir.join(name))?;
        db.set_prepared_statement_cache_capacity(48);
        // set before anything else, as already the next line may have to wait
        // for a second copy of the app
        db.busy_timeout(std::time::Duration::from_secs(5))?;
        db.pragma_update(None, "journal_mode", "WAL")?;
        // FULL: a stroke is on disk once the page hears back. Checkpoints also
        // make the drive empty its own cache, so a power cut can't tear the file
        db.pragma_update(None, "synchronous", "FULL")?;
        db.pragma_update(None, "checkpoint_fullfsync", true)?;
        db.pragma_update(None, "journal_size_limit", 16 * 1024 * 1024)?;
        db.pragma_update(None, "cache_size", -16 * 1024)?;
        db.pragma_update(None, "temp_store", "MEMORY")?;
        db.pragma_update(None, "trusted_schema", false)?;

        if thorough {
            let result: String = db.query_row("PRAGMA quick_check(1)", [], |row| row.get(0))?;
            if result != "ok" {
                return Err(damaged(result));
            }
        }
        migrate(&mut db, MIGRATIONS)?;
        Ok(Store {
            db,
            dir: dir.to_owned(),
        })
    }

    /// Has the next start look at the whole file.
    pub fn check_on_next_start(&self) {
        let _ = File::create(self.dir.join(CHECK_FILE));
    }

    /// Moves the write-ahead log into the file. Called when the app quits.
    pub fn close(self) {
        let _ = self.db.execute_batch("PRAGMA optimize;");
        let _ = self.db.close();
    }

    pub fn load_boards(&self) -> Result<String> {
        let mut statement = self
            .db
            .prepare_cached("SELECT json FROM boards ORDER BY id")?;
        let mut rows = statement.query([])?;
        let mut json = String::from("[");
        while let Some(row) = rows.next()? {
            push_item(&mut json, row.get_ref(0)?.as_str().map_err(from_sql)?);
        }
        json.push(']');
        Ok(json)
    }

    pub fn put_boards(&mut self, boards: &[(String, String)]) -> Result<()> {
        let tx = self.db.transaction()?;
        {
            let mut put = tx.prepare_cached(
                "INSERT INTO boards (id, json) VALUES (?1, ?2)
                 ON CONFLICT (id) DO UPDATE SET json = excluded.json",
            )?;
            for (id, json) in boards {
                check_json(json)?;
                put.execute([id, json])?;
            }
        }
        Ok(tx.commit()?)
    }

    pub fn delete_board(&mut self, board_id: &str) -> Result<()> {
        let tx = self.db.transaction()?;
        tx.execute("DELETE FROM boards WHERE id = ?1", [board_id])?;
        tx.execute("DELETE FROM elements WHERE board_id = ?1", [board_id])?;
        tx.execute("DELETE FROM cursors WHERE board_id = ?1", [board_id])?;
        tx.execute("DELETE FROM versions WHERE board_id = ?1", [board_id])?;
        tx.execute("DELETE FROM kv WHERE key = 'preview:' || ?1", [board_id])?;
        Ok(tx.commit()?)
    }

    pub fn load_scene(&mut self, board_id: &str) -> Result<String> {
        // a transaction, so that the rows and the cursor belong together
        let tx = self.db.transaction()?;
        let mut json = String::from("{\"rows\":[");
        {
            let mut statement = tx.prepare_cached(
                "SELECT id, json, acked FROM elements WHERE board_id = ?1 ORDER BY id",
            )?;
            let mut rows = statement.query([board_id])?;
            let mut first = true;
            while let Some(row) = rows.next()? {
                if !first {
                    json.push(',');
                }
                first = false;
                json.push_str("{\"id\":");
                json.push_str(&quoted(text(row, 0)?)?);
                json.push_str(",\"e\":");
                json.push_str(text(row, 1)?);
                json.push_str(",\"a\":");
                json.push_str(
                    row.get_ref(2)?
                        .as_str_or_null()
                        .map_err(from_sql)?
                        .unwrap_or("null"),
                );
                json.push('}');
            }
        }
        let cursor: Option<String> = tx
            .prepare_cached("SELECT cursor FROM cursors WHERE board_id = ?1")?
            .query_row([board_id], |row| row.get(0))
            .optional()?;
        json.push_str("],\"cursor\":");
        json.push_str(cursor.as_deref().unwrap_or("null"));
        json.push('}');
        Ok(json)
    }

    pub fn write_elements(
        &mut self,
        board_id: &str,
        records: &[ElementRecord],
        cursor: Option<&serde_json::Number>,
    ) -> Result<()> {
        let tx = self.db.transaction()?;
        {
            let mut put = tx.prepare_cached(
                "INSERT INTO elements (board_id, id, json, acked, text, file_id)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6)
                 ON CONFLICT (board_id, id) DO UPDATE SET
                   json = excluded.json, acked = excluded.acked,
                   text = excluded.text, file_id = excluded.file_id",
            )?;
            for ElementRecord(id, json, acked, text, file_id) in records {
                // one broken row would keep the whole board from loading
                check_json(json)?;
                if let Some(acked) = acked {
                    check_json(acked)?;
                }
                put.execute(params![board_id, id, json, acked, text, file_id])?;
            }
        }
        if let Some(cursor) = cursor {
            tx.prepare_cached(
                "INSERT INTO cursors (board_id, cursor) VALUES (?1, ?2)
                 ON CONFLICT (board_id) DO UPDATE SET cursor = excluded.cursor",
            )?
            .execute([board_id, &cursor.to_string()])?;
        }
        Ok(tx.commit()?)
    }

    pub fn delete_elements(&mut self, board_id: &str, ids: &[String]) -> Result<()> {
        let tx = self.db.transaction()?;
        {
            let mut delete =
                tx.prepare_cached("DELETE FROM elements WHERE board_id = ?1 AND id = ?2")?;
            for id in ids {
                delete.execute([board_id, id])?;
            }
        }
        Ok(tx.commit()?)
    }

    pub fn texts(&self) -> Result<BTreeMap<String, String>> {
        let mut statement = self.db.prepare_cached(
            "SELECT board_id, text FROM elements WHERE text IS NOT NULL ORDER BY board_id, id",
        )?;
        let mut rows = statement.query([])?;
        let mut texts = BTreeMap::<String, String>::new();
        while let Some(row) = rows.next()? {
            let line = text(row, 1)?;
            match texts.get_mut(text(row, 0)?) {
                Some(lines) => {
                    lines.push('\n');
                    lines.push_str(line);
                }
                None => {
                    texts.insert(row.get(0)?, line.to_owned());
                }
            }
        }
        Ok(texts)
    }

    pub fn file_ids(&self) -> Result<Vec<String>> {
        let mut statement = self
            .db
            .prepare_cached("SELECT DISTINCT file_id FROM elements WHERE file_id IS NOT NULL")?;
        let ids = statement.query_map([], |row| row.get(0))?;
        Ok(ids.collect::<rusqlite::Result<_>>()?)
    }

    pub fn list_versions(&self, board_id: &str) -> Result<Vec<BoardVersion>> {
        let mut statement = self.db.prepare_cached(
            "SELECT at, device, count, label, data FROM versions WHERE board_id = ?1 ORDER BY at",
        )?;
        let versions = statement.query_map([board_id], |row| {
            Ok(BoardVersion {
                board_id: board_id.to_owned(),
                at: row.get(0)?,
                device: row.get(1)?,
                count: row.get(2)?,
                label: row.get(3)?,
                data: row
                    .get_ref(4)?
                    .as_blob_or_null()?
                    .map(|data| BASE64.encode(data)),
            })
        })?;
        Ok(versions.collect::<rusqlite::Result<_>>()?)
    }

    pub fn put_version(&self, version: &BoardVersion) -> Result<()> {
        let data = version
            .data
            .as_deref()
            .map(|data| BASE64.decode(data))
            .transpose()
            .map_err(|error| Error::Invalid(format!("This version isn't base64: {error}")))?;
        // a version without its drawing (it's in the cloud) must not empty one
        // that has it
        self.db
            .prepare_cached(
                "INSERT INTO versions (board_id, at, device, count, label, data)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6)
                 ON CONFLICT (board_id, at) DO UPDATE SET
                   device = excluded.device, count = excluded.count,
                   label = excluded.label, data = coalesce(excluded.data, data)",
            )?
            .execute(params![
                version.board_id,
                version.at,
                version.device,
                version.count,
                version.label,
                data
            ])?;
        Ok(())
    }

    pub fn delete_versions(&mut self, board_id: &str, times: &[i64]) -> Result<()> {
        let tx = self.db.transaction()?;
        for at in times {
            tx.execute(
                "DELETE FROM versions WHERE board_id = ?1 AND at = ?2",
                params![board_id, at],
            )?;
        }
        Ok(tx.commit()?)
    }

    pub fn kv_get(&self, key: &str) -> Result<String> {
        let json = self
            .db
            .prepare_cached("SELECT json FROM kv WHERE key = ?1")?
            .query_row([key], |row| row.get(0))
            .optional()?;
        Ok(json.unwrap_or_else(|| "null".to_owned()))
    }

    pub fn kv_set(&self, key: &str, json: &str) -> Result<()> {
        check_json(json)?;
        self.db
            .prepare_cached(
                "INSERT INTO kv (key, json) VALUES (?1, ?2)
                 ON CONFLICT (key) DO UPDATE SET json = excluded.json",
            )?
            .execute([key, json])?;
        Ok(())
    }

    pub fn files_get(&mut self, ids: &[String]) -> Result<String> {
        let tx = self.db.transaction()?;
        let mut json = String::from("[");
        {
            let mut get = tx.prepare_cached("SELECT json FROM files WHERE id = ?1")?;
            for id in ids {
                let mut rows = get.query([id])?;
                if let Some(row) = rows.next()? {
                    push_item(&mut json, text(row, 0)?);
                    mark_used(&tx, id)?;
                }
            }
        }
        tx.commit()?;
        json.push(']');
        Ok(json)
    }

    pub fn files_put(&mut self, id: &str, json: &str) -> Result<()> {
        check_json(json)?;
        let tx = self.db.transaction()?;
        tx.prepare_cached(
            "INSERT INTO files (id, json) VALUES (?1, ?2)
             ON CONFLICT (id) DO UPDATE SET json = excluded.json",
        )?
        .execute([id, json])?;
        // the element that uses it may be written a moment later, and tidying
        // up leaves alone what was used today
        mark_used(&tx, id)?;
        Ok(tx.commit()?)
    }

    pub fn files_list(&self) -> Result<Vec<FileUse>> {
        let mut statement = self.db.prepare_cached(
            "SELECT files.id, file_uses.at FROM files
             LEFT JOIN file_uses ON file_uses.id = files.id ORDER BY files.id",
        )?;
        let files = statement.query_map([], |row| {
            Ok(FileUse {
                id: row.get(0)?,
                last_retrieved: row.get(1)?,
            })
        })?;
        Ok(files.collect::<rusqlite::Result<_>>()?)
    }

    pub fn files_delete(&mut self, ids: &[String]) -> Result<()> {
        let tx = self.db.transaction()?;
        for id in ids {
            tx.execute("DELETE FROM files WHERE id = ?1", [id])?;
            tx.execute("DELETE FROM file_uses WHERE id = ?1", [id])?;
        }
        Ok(tx.commit()?)
    }
}

fn migrate(db: &mut Connection, steps: &[&str]) -> Result<()> {
    if user_version(db)? == steps.len() {
        return Ok(());
    }
    // locked first and read again, so that two copies of the app can't take the
    // same step
    let tx = db.transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)?;
    let taken = user_version(&tx)?;
    if taken > steps.len() {
        return Err(Error::Invalid(
            "These drawings were last opened with a newer Dyldraw. Update this one to open them."
                .to_owned(),
        ));
    }
    for step in &steps[taken..] {
        tx.execute_batch(step)?;
    }
    tx.pragma_update(None, "user_version", steps.len() as i64)?;
    Ok(tx.commit()?)
}

fn user_version(db: &Connection) -> Result<usize> {
    let version: i64 = db.query_row("PRAGMA user_version", [], |row| row.get(0))?;
    Ok(version.max(0) as usize)
}

/// Copies every row that can still be read into a new file, and returns how many
/// boards that were. Only fails if the new file can't be written.
fn rescue(dir: &Path) -> Result<usize> {
    for suffix in ["", "-wal", "-shm"] {
        match fs::remove_file(dir.join(format!("{RESCUED_FILE}{suffix}"))) {
            Err(error) if error.kind() != std::io::ErrorKind::NotFound => return Err(error.into()),
            _ => {}
        }
    }
    let mut new = Store::open_file(dir, RESCUED_FILE, false)?.db;
    if let Ok(old) = Connection::open_with_flags(dir.join(FILE), OpenFlags::SQLITE_OPEN_READ_ONLY) {
        for (table, columns) in TABLES {
            // from both ends, as reading stops at the first broken page
            for order in ["ASC", "DESC"] {
                copy_table(&old, &mut new, table, columns, order)?;
            }
        }
    }
    // What the library had in common with the cloud: a shape that's in there but
    // got lost here would count as deleted, everywhere.
    new.execute("DELETE FROM kv WHERE key LIKE 'library:%'", [])?;
    // so that boards that aren't open are fetched again, too
    new.execute(
        "UPDATE boards SET json = json_set(json, '$.pulledAt', 0)
         WHERE json_type(json, '$.pulledAt') IS NOT NULL",
        [],
    )?;
    let boards: i64 = new.query_row("SELECT count(*) FROM boards", [], |row| row.get(0))?;
    // all of it has to be in the file itself, as only that is moved
    new.pragma_update(None, "journal_mode", "DELETE")?;
    new.close().map_err(|(_, error)| error)?;
    Ok(boards as usize)
}

/// Moves the database, with its log, into a folder of its own next to it.
fn set_aside(dir: &Path) -> Result<PathBuf> {
    let stamp = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |time| time.as_millis());
    let folder = dir.join(format!("Damaged drawings {stamp}"));
    fs::create_dir(&folder)?;
    // the log first: without the main file next to it, nobody would take it for
    // the log of the new one
    for suffix in ["-wal", "-shm", ""] {
        let name = format!("{FILE}{suffix}");
        match fs::rename(dir.join(&name), folder.join(&name)) {
            Err(error) if error.kind() != std::io::ErrorKind::NotFound => return Err(error.into()),
            _ => {}
        }
    }
    Ok(folder)
}

fn copy_table(
    old: &Connection,
    new: &mut Connection,
    table: &str,
    columns: &[&str],
    order: &str,
) -> Result<()> {
    let names = columns.join(", ");
    let marks = vec!["?"; columns.len()].join(", ");
    let json = columns.iter().position(|column| *column == "json");

    // what can't be read stays in the old file
    let Ok(mut read) = old.prepare(&format!(
        "SELECT {names} FROM {table} ORDER BY rowid {order}"
    )) else {
        return Ok(());
    };
    let Ok(mut rows) = read.query([]) else {
        return Ok(());
    };
    let tx = new.transaction()?;
    {
        let mut write = tx.prepare(&format!(
            "INSERT OR IGNORE INTO {table} ({names}) VALUES ({marks})"
        ))?;
        // stops at the first page that can't be read, and keeps what came before
        while let Ok(Some(row)) = rows.next() {
            let Ok(values) = (0..columns.len())
                .map(|column| row.get::<_, rusqlite::types::Value>(column))
                .collect::<rusqlite::Result<Vec<_>>>()
            else {
                continue;
            };
            let readable = json.is_none_or(|column| match &values[column] {
                rusqlite::types::Value::Text(json) => check_json(json).is_ok(),
                _ => false,
            });
            if !readable {
                continue;
            }
            match write.execute(params_from_iter(values)) {
                // damaged, too, if it doesn't fit its column
                Err(error)
                    if !matches!(
                        error.sqlite_error_code(),
                        Some(ErrorCode::ConstraintViolation | ErrorCode::TypeMismatch)
                    ) =>
                {
                    return Err(error.into());
                }
                _ => {}
            }
        }
    }
    Ok(tx.commit()?)
}

fn mark_used(tx: &Transaction, id: &str) -> Result<()> {
    let now = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |time| time.as_millis() as i64);
    tx.prepare_cached(
        "INSERT INTO file_uses (id, at) VALUES (?1, ?2)
         ON CONFLICT (id) DO UPDATE SET at = excluded.at",
    )?
    .execute(params![id, now])?;
    Ok(())
}

fn push_item(list: &mut String, json: &str) {
    if list.len() > 1 {
        list.push(',');
    }
    list.push_str(json);
}

fn text<'a>(row: &'a Row, column: usize) -> Result<&'a str> {
    row.get_ref(column)?.as_str().map_err(from_sql)
}

fn from_sql(error: rusqlite::types::FromSqlError) -> Error {
    Error::Invalid(error.to_string())
}

fn quoted(text: &str) -> Result<String> {
    serde_json::to_string(text).map_err(|error| Error::Invalid(error.to_string()))
}

fn check_json(json: &str) -> Result<()> {
    serde_json::from_str::<IgnoredAny>(json)
        .map(|_| ())
        .map_err(|error| Error::Invalid(format!("This isn't JSON: {error}")))
}

fn damaged(detail: String) -> Error {
    Error::Sqlite(rusqlite::Error::SqliteFailure(
        rusqlite::ffi::Error::new(rusqlite::ffi::SQLITE_CORRUPT),
        Some(detail),
    ))
}

#[cfg(test)]
mod tests;
