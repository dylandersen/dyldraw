import { mockIPC, mockWindows } from "@tauri-apps/api/mocks";

/**
 * The native side of the Mac app as far as a page can tell: the commands of
 * desktop/src-tauri, in memory. Everything goes through JSON, and `store_*`
 * runs one after the other, like it does there.
 */

type Row = {
  element: string;
  acked: string | null;
  text: string | null;
  fileId: string | null;
};

const isText = (value: unknown) => typeof value === "string";
const isTextOrNull = (value: unknown) => value === null || isText(value);

const check = (isRight: boolean, what: string) => {
  if (!isRight) {
    throw new Error(`invalid args: ${what}`);
  }
};

export const fakeNative = () => {
  const boards = new Map<string, string>();
  const elements = new Map<string, Map<string, Row>>();
  const cursors = new Map<string, number>();
  const versions = new Map<string, any>();
  const kv = new Map<string, string>();
  const files = new Map<string, { json: string; lastRetrieved: number }>();

  const calls: { command: string; args: any }[] = [];
  const failing = new Set<string>();
  const answers: Record<string, (args: any) => unknown> = {};

  const rowsOf = (boardId: string) =>
    [...(elements.get(boardId) ?? [])].sort(([a], [b]) => (a < b ? -1 : 1));
  const parsed = (json: Iterable<string>) => JSON.parse(`[${[...json]}]`);

  const store: Record<string, (args: any) => unknown> = {
    store_load_boards: () => parsed(boards.values()),
    store_put_boards: (args) => {
      for (const [id, json] of args.boards) {
        check(isText(id) && isText(json), "boards");
        boards.set(id, json);
      }
    },
    store_delete_board: ({ boardId }) => {
      boards.delete(boardId);
      elements.delete(boardId);
      cursors.delete(boardId);
      kv.delete(`preview:${boardId}`);
      for (const [key, version] of versions) {
        version.boardId === boardId && versions.delete(key);
      }
    },
    store_load_scene: ({ boardId }) => ({
      rows: rowsOf(boardId).map(([id, { element, acked }]) => ({
        id,
        e: JSON.parse(element),
        a: acked && JSON.parse(acked),
      })),
      cursor: cursors.get(boardId) ?? null,
    }),
    store_write_elements: ({ boardId, records, cursor }) => {
      check(isText(boardId), "boardId");
      check(cursor === null || Number.isInteger(cursor), "cursor");
      for (const [id, element, acked, text, fileId] of records) {
        check(
          isText(id) &&
            isText(element) &&
            isTextOrNull(acked) &&
            isTextOrNull(text) &&
            isTextOrNull(fileId),
          "records",
        );
        // what serde says about half an emoji
        check(!/\p{Surrogate}/u.test(text ?? ""), "lone surrogate");
      }
      const rows = elements.get(boardId) ?? new Map<string, Row>();
      elements.set(boardId, rows);
      for (const [id, element, acked, text, fileId] of records) {
        rows.set(id, { element, acked, text, fileId });
      }
      if (cursor !== null) {
        cursors.set(boardId, cursor);
      }
    },
    store_delete_elements: ({ boardId, ids }) =>
      ids.forEach((id: string) => elements.get(boardId)?.delete(id)),
    store_texts: () =>
      Object.fromEntries(
        [...elements.keys()].flatMap((boardId) => {
          const texts = rowsOf(boardId).flatMap(([, { text }]) => text ?? []);
          return texts.length ? [[boardId, texts.join("\n")]] : [];
        }),
      ),
    store_file_ids: () => [
      ...new Set(
        [...elements.values()].flatMap((rows) =>
          [...rows.values()].flatMap(({ fileId }) => fileId ?? []),
        ),
      ),
    ],

    store_list_versions: ({ boardId }) =>
      [...versions.values()]
        .filter((version) => version.boardId === boardId)
        .sort((a, b) => a.at - b.at),
    store_put_version: ({ version }) => {
      check("data" in version && isTextOrNull(version.data), "data");
      versions.set(`${version.boardId}/${version.at}`, version);
    },
    store_delete_versions: ({ boardId, times }) =>
      times.forEach((at: number) => versions.delete(`${boardId}/${at}`)),

    store_kv_get: ({ key }) => JSON.parse(kv.get(key) ?? "null"),
    store_kv_set: ({ key, value }) => {
      check(isText(value), "value");
      kv.set(key, value);
    },

    store_files_get: ({ ids }) => {
      const found = ids.filter((id: string) => files.has(id));
      found.forEach((id: string) => {
        files.get(id)!.lastRetrieved = Date.now();
      });
      return parsed(found.map((id: string) => files.get(id)!.json));
    },
    store_files_put: ({ id, json }) => {
      files.set(id, { json, lastRetrieved: Date.now() });
    },
    store_files_list: () =>
      [...files].map(([id, { lastRetrieved }]) => ({ id, lastRetrieved })),
    store_files_delete: ({ ids }) =>
      ids.forEach((id: string) => files.delete(id)),
  };

  let queue: Promise<unknown> = Promise.resolve();
  const run = async (command: string, args: any) => {
    if (failing.has(command)) {
      // errors are plain strings
      // eslint-disable-next-line no-throw-literal
      throw "database or disk is full";
    }
    const answer = answers[command] ?? store[command];
    const result = await answer?.(args);
    return result === undefined ? null : JSON.parse(JSON.stringify(result));
  };

  mockWindows("main");
  mockIPC(
    (command, args) => {
      const copy = JSON.parse(JSON.stringify(args ?? {}));
      calls.push({ command, args: copy });
      if (!command.startsWith("store_")) {
        return run(command, copy);
      }
      const result = queue.then(
        () => new Promise((resolve) => setTimeout(resolve)),
      );
      const answer = result.then(() => run(command, copy));
      queue = answer.catch(() => {});
      return answer;
    },
    { shouldMockEvents: true },
  );

  return {
    calls,
    /** commands that fail from now on */
    failing,
    /** what everything that isn't storage says */
    answers,
    boards,
    elements,
    cursors,
    kv,
    files,
    /** the arguments of every call of a command */
    argsOf: (name: string) =>
      calls.filter(({ command }) => command === name).map(({ args }) => args),
  };
};
