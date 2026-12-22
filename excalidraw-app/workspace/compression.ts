/** gzip via the platform; ~4–8x smaller for drawings and off the main thread */

const pipe = async (data: Uint8Array, stream: GenericTransformStream) =>
  new Uint8Array(
    await new Response(
      new Blob([data as BlobPart]).stream().pipeThrough(stream),
    ).arrayBuffer(),
  );

export const gzipJSON = async (json: string): Promise<Uint8Array> => {
  if (typeof CompressionStream === "undefined") {
    const { gzip } = await import("pako");
    return gzip(json);
  }
  return pipe(new TextEncoder().encode(json), new CompressionStream("gzip"));
};

export const gunzipJSON = async (data: Uint8Array): Promise<string> => {
  if (typeof DecompressionStream === "undefined") {
    const { ungzip } = await import("pako");
    return ungzip(data, { to: "string" });
  }
  return new TextDecoder().decode(
    await pipe(data, new DecompressionStream("gzip")),
  );
};
