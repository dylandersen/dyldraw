use std::{
    borrow::Cow,
    io::{Seek, SeekFrom, Write},
    sync::atomic::{AtomicU32, Ordering},
};

use serde_json::{Value, json};

use super::*;

/// A folder that's gone when the test is.
struct Folder(PathBuf);

impl Folder {
    fn new() -> Self {
        static COUNT: AtomicU32 = AtomicU32::new(0);
        let folder = std::env::temp_dir().join(format!(
            "dyldraw-test-{}-{}",
            std::process::id(),
            COUNT.fetch_add(1, Ordering::Relaxed)
        ));
        fs::create_dir_all(&folder).unwrap();
        Folder(folder)
    }

    fn open(&self) -> Store {
        let (store, aside) = Store::open(&self.0).unwrap();
        assert!(aside.is_none());
        store
    }
}

impl Drop for Folder {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}

fn record<'a>(id: &'a str, json: &'a str) -> ElementRecord<'a> {
    ElementRecord(Cow::Borrowed(id), Cow::Borrowed(json), None, None, None)
}

fn parse(json: &str) -> Value {
    serde_json::from_str(json).unwrap()
}

#[test]
fn boards_come_back_as_they_were() {
    let folder = Folder::new();
    // order of keys, escapes, half an emoji and odd numbers all stay
    let json = r#"{"z":1,"id":"a","name":"Größe \ud83d \"x\"\n","n":1e21,"f":0.10}"#;
    let mut store = folder.open();
    store
        .put_boards(&[("a".into(), json.into()), ("b".into(), "{}".into())])
        .unwrap();
    store
        .put_boards(&[("b".into(), "{\"b\":2}".into())])
        .unwrap();
    store.close();
    assert_eq!(
        folder.open().load_boards().unwrap(),
        format!("[{json},{{\"b\":2}}]")
    );
}

#[test]
fn a_scene_keeps_its_exact_json() {
    let folder = Folder::new();
    let mut store = folder.open();
    assert_eq!(
        store.load_scene("nothing").unwrap(),
        r#"{"rows":[],"cursor":null}"#
    );
    let element = r#"{"id":"e\"1","version":3,"x":1.0,"text":"\ud83d"}"#;
    store
        .write_elements(
            "a",
            &[
                ElementRecord(
                    "e\"1".into(),
                    element.into(),
                    Some("[3,99]".into()),
                    None,
                    None,
                ),
                record("e2", "{\"id\":\"e2\"}"),
            ],
            Some(&serde_json::Number::from(1_760_000_000_123_i64)),
        )
        .unwrap();
    // leaves the cursor as it is
    store
        .write_elements("a", &[record("e2", "{\"id\":2}")], None)
        .unwrap();
    store
        .write_elements("b", &[record("e2", "{}")], None)
        .unwrap();
    assert_eq!(
        store.load_scene("a").unwrap(),
        format!(
            r#"{{"rows":[{{"id":"e\"1","e":{element},"a":[3,99]}},{{"id":"e2","e":{{"id":2}},"a":null}}],"cursor":1760000000123}}"#
        )
    );
}

#[test]
fn a_write_is_all_or_nothing() {
    let folder = Folder::new();
    let mut store = folder.open();
    let result = store.write_elements(
        "a",
        &[record("e1", "{}"), record("e2", "{not json")],
        Some(&serde_json::Number::from(5)),
    );
    assert!(result.is_err());
    assert_eq!(
        store.load_scene("a").unwrap(),
        r#"{"rows":[],"cursor":null}"#
    );
}

#[test]
fn texts_and_pictures_of_all_boards() {
    let folder = Folder::new();
    let mut store = folder.open();
    let with = |id: &'static str, text: Option<&str>, file: Option<&str>| {
        ElementRecord(
            id.into(),
            "{}".into(),
            None,
            text.map(Into::into),
            file.map(Into::into),
        )
    };
    store
        .write_elements(
            "a",
            &[
                with("2", Some("second"), None),
                with("1", Some("first\nline"), None),
                with("3", None, Some("f1")),
            ],
            None,
        )
        .unwrap();
    store
        .write_elements(
            "b",
            &[with("1", Some("other"), None), with("2", None, Some("f1"))],
            None,
        )
        .unwrap();
    assert_eq!(
        serde_json::to_value(store.texts().unwrap()).unwrap(),
        json!({ "a": "first\nline\nsecond", "b": "other" })
    );
    assert_eq!(store.file_ids().unwrap(), ["f1"]);

    store
        .write_elements("a", &[with("1", None, None)], None)
        .unwrap();
    assert_eq!(store.texts().unwrap()["a"], "second");
    store
        .delete_elements("a", &["2".into(), "3".into()])
        .unwrap();
    assert!(!store.texts().unwrap().contains_key("a"));
    assert_eq!(store.file_ids().unwrap(), ["f1"]);
}

#[test]
fn deleting_a_board_takes_everything_of_it() {
    let folder = Folder::new();
    let mut store = folder.open();
    for id in ["a", "b"] {
        store.put_boards(&[(id.into(), "{}".into())]).unwrap();
        store
            .write_elements(id, &[record("e", "{}")], Some(&1.into()))
            .unwrap();
        store.put_version(&version(id, 1, Some("AAAA"))).unwrap();
        store.kv_set(&format!("preview:{id}"), "\"x\"").unwrap();
    }
    store.delete_board("a").unwrap();
    assert_eq!(store.load_boards().unwrap(), "[{}]");
    assert_eq!(
        store.load_scene("a").unwrap(),
        r#"{"rows":[],"cursor":null}"#
    );
    assert!(store.list_versions("a").unwrap().is_empty());
    assert_eq!(store.kv_get("preview:a").unwrap(), "null");

    assert_eq!(
        parse(&store.load_scene("b").unwrap()),
        json!({ "rows": [{ "id": "e", "e": {}, "a": null }], "cursor": 1 })
    );
    assert_eq!(store.list_versions("b").unwrap().len(), 1);
    assert_eq!(store.kv_get("preview:b").unwrap(), "\"x\"");
}

fn version(board_id: &str, at: i64, data: Option<&str>) -> BoardVersion {
    BoardVersion {
        board_id: board_id.into(),
        at,
        device: "Mac".into(),
        count: 3,
        label: None,
        data: data.map(Into::into),
    }
}

#[test]
fn versions() {
    let folder = Folder::new();
    let mut store = folder.open();
    let first = version("a", 1_760_000_000_000, Some("H4sIAAAA/+8="));
    let second = BoardVersion {
        label: Some("Before".into()),
        ..version("a", 1_760_000_000_001, None)
    };
    store.put_version(&second).unwrap();
    store.put_version(&first).unwrap();
    assert_eq!(store.list_versions("a").unwrap(), [first.clone(), second]);

    // a copy without its drawing doesn't empty the one that has it
    store.put_version(&version("a", first.at, None)).unwrap();
    assert_eq!(store.list_versions("a").unwrap()[0], first);

    assert!(
        store
            .put_version(&version("a", 3, Some("no base64!")))
            .is_err()
    );
    store.delete_versions("a", &[first.at, 42]).unwrap();
    assert_eq!(store.list_versions("a").unwrap().len(), 1);
}

#[test]
fn kv() {
    let folder = Folder::new();
    let store = folder.open();
    assert_eq!(store.kv_get("x").unwrap(), "null");
    store.kv_set("x", "[1,  2]").unwrap();
    assert_eq!(store.kv_get("x").unwrap(), "[1,  2]");
    assert!(store.kv_set("x", "undefined").is_err());
    assert_eq!(store.kv_get("x").unwrap(), "[1,  2]");
}

#[test]
fn files() {
    let folder = Folder::new();
    let mut store = folder.open();
    store.files_put("f1", "{\"id\":\"f1\"}").unwrap();
    store.files_put("f2", "{\"id\":\"f2\"}").unwrap();
    store.db.execute("UPDATE file_uses SET at = 5", []).unwrap();
    assert_eq!(
        store.files_get(&["f2".into(), "missing".into()]).unwrap(),
        "[{\"id\":\"f2\"}]"
    );
    let list = store.files_list().unwrap();
    assert_eq!(list[0].last_retrieved, Some(5));
    assert!(list[1].last_retrieved > Some(1_700_000_000_000));
    store.files_delete(&["f1".into()]).unwrap();
    assert_eq!(store.files_list().unwrap().len(), 1);
}

#[test]
fn migrations_run_once_and_in_order() {
    let folder = Folder::new();
    let mut db = Connection::open(folder.0.join("m.db")).unwrap();
    let steps = [
        "CREATE TABLE t (a); INSERT INTO t VALUES (1);",
        "ALTER TABLE t ADD COLUMN b; UPDATE t SET b = a + 1;",
        "this is not SQL",
    ];
    migrate(&mut db, &steps[..1]).unwrap();
    migrate(&mut db, &steps[..2]).unwrap();
    migrate(&mut db, &steps[..2]).unwrap();
    let row: (i64, i64) = db
        .query_row("SELECT a, b FROM t", [], |row| {
            Ok((row.get(0)?, row.get(1)?))
        })
        .unwrap();
    assert_eq!(row, (1, 2));
    // a step that fails leaves everything as it was
    assert!(migrate(&mut db, &steps).is_err());
    assert_eq!(user_version(&db).unwrap(), 2);
}

#[test]
fn a_newer_file_is_left_alone() {
    let folder = Folder::new();
    let store = folder.open();
    store.kv_set("x", "1").unwrap();
    store.db.pragma_update(None, "user_version", 99).unwrap();
    store.close();
    let error = Store::open(&folder.0).err().unwrap();
    assert!(!error.is_damage());
    assert!(folder.0.join(FILE).exists());
    assert_eq!(fs::read_dir(&folder.0).unwrap().count(), 1);
}

#[test]
fn a_file_that_is_no_database_is_set_aside() {
    let folder = Folder::new();
    let garbage = b"This is not a database, whatever its name says. ".repeat(50);
    fs::write(folder.0.join(FILE), &garbage).unwrap();
    let (store, aside) = Store::open(&folder.0).unwrap();
    let aside = aside.unwrap();
    assert_eq!(fs::read(aside.folder.join(FILE)).unwrap(), garbage);
    assert_eq!(aside.boards, 0);
    store.kv_set("x", "1").unwrap();
    store.close();
    assert_eq!(folder.open().kv_get("x").unwrap(), "1");
}

#[test]
fn a_damaged_file_gives_back_what_can_be_read() {
    let folder = Folder::new();
    let mut store = folder.open();
    store
        .put_boards(&[("a".into(), r#"{"name":"A","pulledAt":7}"#.into())])
        .unwrap();
    store.kv_set("library:me", r#"{"shape":1}"#).unwrap();
    store.kv_set("other", "1").unwrap();
    let big = format!("{{\"t\":\"{}\"}}", "x".repeat(900));
    let ids: Vec<String> = (0..2000).map(|n| format!("e{n:05}")).collect();
    let records: Vec<_> = ids.iter().map(|id| record(id, &big)).collect();
    store
        .write_elements("a", &records, Some(&5.into()))
        .unwrap();
    store.close();

    // from a rescue that was interrupted
    fs::write(folder.0.join(RESCUED_FILE), "half of it").unwrap();

    let path = folder.0.join(FILE);
    let size = fs::metadata(&path).unwrap().len();
    let mut file = File::options().write(true).open(&path).unwrap();
    file.seek(SeekFrom::Start(size / 2)).unwrap();
    file.write_all(&[0xff; 3 * 4096]).unwrap();
    drop(file);

    // the first pages are fine, so it opens, until something is read
    let (mut store, aside) = Store::open(&folder.0).unwrap();
    assert!(aside.is_none());
    assert!(store.load_scene("a").unwrap_err().is_damage());
    store.check_on_next_start();
    store.close();

    let (mut store, aside) = Store::open(&folder.0).unwrap();
    let aside = aside.unwrap();
    assert_eq!(aside.boards, 1);
    assert!(aside.folder.join(FILE).exists());
    let rows = parse(&store.load_scene("a").unwrap())["rows"]
        .as_array()
        .unwrap()
        .len();
    assert!(rows > 1500, "only {rows} elements were rescued");
    assert!(!folder.0.join(CHECK_FILE).exists());
    assert!(!folder.0.join(RESCUED_FILE).exists());
    // nothing may claim that the holes were ever filled
    assert!(parse(&store.load_scene("a").unwrap())["cursor"].is_null());
    assert_eq!(parse(&store.load_boards().unwrap())[0]["pulledAt"], 0);
    assert_eq!(store.kv_get("library:me").unwrap(), "null");
    assert_eq!(store.kv_get("other").unwrap(), "1");
    store.close();
    folder.open();
}

#[test]
fn a_rescue_that_was_nearly_done_is_finished() {
    let folder = Folder::new();
    let store = folder.open();
    store.kv_set("x", "1").unwrap();
    store.close();
    fs::rename(folder.0.join(FILE), folder.0.join(RESCUED_FILE)).unwrap();
    assert_eq!(folder.open().kv_get("x").unwrap(), "1");
}

#[test]
fn two_connections_write_at_the_same_time() {
    let folder = Folder::new();
    folder.open().close();
    let threads: Vec<_> = ["a", "b", "c", "d"]
        .into_iter()
        .map(|board| {
            let mut store = folder.open();
            std::thread::spawn(move || {
                for n in 0..100 {
                    let id = format!("e{n}");
                    store
                        .write_elements(board, &[record(&id, "{}")], Some(&n.into()))
                        .unwrap();
                    store.load_scene(board).unwrap();
                }
            })
        })
        .collect();
    for thread in threads {
        thread.join().unwrap();
    }
    let mut store = folder.open();
    for board in ["a", "b", "c", "d"] {
        let scene = parse(&store.load_scene(board).unwrap());
        assert_eq!(scene["rows"].as_array().unwrap().len(), 100);
        assert_eq!(scene["cursor"], 99);
    }
}
