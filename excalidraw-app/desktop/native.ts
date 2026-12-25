import { invoke } from "@tauri-apps/api/core";

import type { InvokeArgs, InvokeOptions } from "@tauri-apps/api/core";

/** Asks the native side to do something. It fails with a string. */
export const call = async <T = void>(
  command: string,
  args?: InvokeArgs,
  options?: InvokeOptions,
): Promise<T> => {
  try {
    return await invoke<T>(command, args, options);
  } catch (error) {
    throw error instanceof Error ? error : new Error(String(error));
  }
};

/** How long after the start it is, with `DYLDRAW_TRACE=1`. */
export const mark = (name: string) => {
  void call("startup_mark", { name }).catch(() => {});
};

/** The person's own browser. */
export const openExternal = (url: string) => {
  void call("open_external", { url }).catch((error) =>
    console.warn("Couldn't open", url, error),
  );
};
