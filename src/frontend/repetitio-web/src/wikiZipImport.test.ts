// @vitest-environment node
import { BlobWriter, TextReader, Uint8ArrayReader, ZipWriter } from "@zip.js/zip.js";
import { expect, it } from "vitest";
import { getWikiBatchImageSources, parseWikiBatchImport } from "./wikiImport";
import { readWikiZip } from "./wikiZipImport";

const imagePath = "images/chapter-01.png";
const image = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const csharp = "// Follow the probability as a fraction.\nConsole.WriteLine(2.0 / 5);";
const json = JSON.stringify({ pages: [{
  title: "Probability",
  children: [{ title: "Chapter one", sections: [{ heading: "Conditional probability", blocks: [
    { type: "image", assetPath: imagePath, alt: "Probability tree", caption: "Figure 1, p. 12" },
    { type: "code", language: "csharp", content: csharp }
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
  const file = await imported.assets.get(imagePath)!();
  expect(file.type).toBe("image/png");
  expect(new Uint8Array(await file.arrayBuffer())).toEqual(image);
  const id = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee";
  const [book] = parseWikiBatchImport(imported.json, () => id);
  expect(book.children?.[0].contentMarkdown).toContain(`![Probability tree](wiki-image:${id})\n\nFigure 1, p. 12`);
  expect(book.children?.[0].contentMarkdown).toContain("```csharp\n" + csharp);
});

it("indexes more than 250 entries and reads images individually above the former total limit", async () => {
  const paths = Array.from({ length: 300 }, (_, index) => `images/figure-${index + 1}.png`);
  const manifest = JSON.stringify({ pages: [{
    title: "Illustrated book",
    sections: [{ heading: "Figures", blocks: paths.map(assetPath => ({ type: "image", assetPath })) }]
  }] });
  const largerImage = new Uint8Array(448 * 1024);
  largerImage.set(image);
  expect(paths.length * largerImage.length).toBeGreaterThan(120 * 1024 * 1024);
  const files = Object.fromEntries(paths.map(path => [path, largerImage]));
  const imported = await readWikiZip(await zip({ "wiki.json": manifest, ...files }));
  expect([...imported.assets.keys()]).toEqual(paths);
  const last = await imported.assets.get(paths.at(-1)!)!();
  expect(last.size).toBe(largerImage.length);
  const id = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee";
  const [book] = parseWikiBatchImport(imported.json, path => imported.assets.has(path) ? id : "");
  expect(book.contentMarkdown?.match(/wiki-image:/g)).toHaveLength(paths.length);
}, 30_000);

it("loads a manifest larger than 4 MiB with more than 500 pages and 12 remote images", async () => {
  const pages = Array.from({ length: 501 }, (_, index) => ({
    title: `Chapter ${index}`,
    lead: ["A detailed explanation. ".repeat(440)],
    blocks: index < 13 ? [{ type: "image", sourceUrl: `https://example.com/image-${index}.png` }] : []
  }));
  const manifest = JSON.stringify({ pages });
  expect(new Blob([manifest]).size).toBeGreaterThan(4 * 1024 * 1024);
  const result = await readWikiZip(await zip({ "wiki.json": manifest }));
  expect(result.json).toBe(manifest);
  expect(getWikiBatchImageSources(result.json).urls).toHaveLength(13);
  expect(parseWikiBatchImport(result.json, () => "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee")).toHaveLength(501);
});

it("rejects archives with missing illustrations, misplaced manifests or traversal paths", async () => {
  await expect(readWikiZip(await zip({ "wiki.json": json }))).rejects.toThrow("Missing ZIP image");
  await expect(readWikiZip(await zip({ [imagePath]: image }))).rejects.toThrow("wiki.json at its root");
  await expect(readWikiZip(await zip({ "wiki.json": json, "images/../chapter-01.png": image })))
    .rejects.toThrow(/Unsafe filename|Unexpected ZIP file/);
});
