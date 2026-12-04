import { BlobReader, ZipReader, type FileEntry } from "@zip.js/zip.js";
import { getWikiAssetMediaType, getWikiBatchImageSources, isWikiAssetPath } from "./wikiImport";

const mib = 1024 * 1024;
const maxImageBytes = 10 * mib;
const maxJsonBytes = 4 * mib;

async function readEntry(entry: FileEntry, limit: number): Promise<ArrayBuffer[]> {
  const chunks: ArrayBuffer[] = [];
  let bytes = 0;
  await entry.getData(new WritableStream<Uint8Array>({
    write(chunk) {
      bytes += chunk.byteLength;
      if (bytes > limit || bytes > entry.uncompressedSize) {
        throw new Error(`ZIP entry exceeds its allowed size: ${entry.filename}.`);
      }
      chunks.push(new Uint8Array(chunk).buffer);
    }
  }), { checkCrc32: true, useWebWorkers: false });
  if (bytes !== entry.uncompressedSize) throw new Error(`Incorrect size for ZIP entry: ${entry.filename}.`);
  return chunks;
}

export async function readWikiZip(file: Blob) {
  const reader = new ZipReader(new BlobReader(file));
  try {
    let manifest: FileEntry | undefined;
    const assets = new Map<string, () => Promise<File>>();
    const names = new Set<string>();
    for await (const entry of reader.getEntriesGenerator()) {
      const path = entry.filename;
      if (names.has(path)) throw new Error(`Duplicate ZIP entry: ${path}.`);
      names.add(path);
      if (entry.directory) {
        if (path !== "images/" && !(path.endsWith("/") && isWikiAssetPath(path.slice(0, -1)))) {
          throw new Error(`Unexpected ZIP directory: ${path}.`);
        }
        continue;
      }
      if (entry.encrypted) throw new Error(`Encrypted ZIP entries are unsupported: ${path}.`);
      if (path === "wiki.json") {
        if (entry.uncompressedSize > maxJsonBytes) throw new Error("wiki.json can be at most 4 MiB.");
        manifest = entry;
        continue;
      }
      const type = getWikiAssetMediaType(path);
      if (!isWikiAssetPath(path) || !type) throw new Error(`Unexpected ZIP file: ${path}. Use wiki.json and images/.`);
      if (entry.uncompressedSize <= 0 || entry.uncompressedSize > maxImageBytes) {
        throw new Error(`ZIP image must be nonempty and at most 10 MiB: ${path}.`);
      }
      const name = path.split("/").at(-1)!;
      assets.set(path, async () => new File(await readEntry(entry, maxImageBytes), name, { type }));
    }
    if (!manifest) throw new Error("The ZIP must contain wiki.json at its root.");
    const json = await new Blob(await readEntry(manifest, maxJsonBytes)).text();
    const sources = getWikiBatchImageSources(json);
    for (const path of sources.assets) {
      if (!assets.has(path)) throw new Error(`Missing ZIP image: ${path}.`);
    }

    return { json, assets };
  } finally {
    // BlobReader uses random-access slices, so closing the reader does not invalidate entry reads.
    await reader.close();
  }
}
