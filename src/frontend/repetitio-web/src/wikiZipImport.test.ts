// @vitest-environment node
import { BlobWriter, TextReader, Uint8ArrayReader, ZipWriter } from "@zip.js/zip.js";
import { expect, it } from "vitest";
import { getWikiBatchImageSources, parseWikiBatchImport } from "./wikiImport";
import { readWikiZip } from "./wikiZipImport";

const imagePath = "images/chapter-01.png";
const image = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const json = JSON.stringify({ pages: [{
  title: "Probability",
  children: [{ title: "Chapter one", sections: [{ heading: "Conditional probability", blocks: [
    { type: "image", assetPath: imagePath, alt: "Probability tree", caption: "Figure 1, p. 12" }
  ] }] }]
}] });

async function zip(files: Record<string, string | Uint8Array>) {
  const writer = new ZipWriter(new BlobWriter(), { useWebWorkers: false });
  for (const [path, data] of Object.entries(files)) {
    await writer.add(path, typeof data === "string" ? new TextReader(data) : new Uint8ArrayReader(data));
  }
  return writer.close();
}

it("reads a real compressed ZIP, retains image bytes and resolves the image inside a chapter", async () => {
  const imported = await readWikiZip(await zip({ "wiki.json": json, [imagePath]: image }));
  expect(getWikiBatchImageSources(imported.json)).toEqual({ assets: [imagePath], urls: [] });
  const file = imported.assets.get(imagePath)!;
  expect(file.type).toBe("image/png");
  expect(new Uint8Array(await file.arrayBuffer())).toEqual(image);
  const id = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee";
  const [book] = parseWikiBatchImport(imported.json, () => id);
  expect(book.children?.[0].contentMarkdown).toContain(`![Probability tree](wiki-image:${id})\n\nFigure 1, p. 12`);
});

it("rejects archives with missing illustrations, misplaced manifests or traversal paths", async () => {
  await expect(readWikiZip(await zip({ "wiki.json": json }))).rejects.toThrow("Missing ZIP image");
  await expect(readWikiZip(await zip({ [imagePath]: image }))).rejects.toThrow("wiki.json at its root");
  await expect(readWikiZip(await zip({ "wiki.json": json, "images/../chapter-01.png": image })))
    .rejects.toThrow(/Unsafe filename|Unexpected ZIP file/);
});
