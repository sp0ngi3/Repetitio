import { afterEach, expect, it, vi } from "vitest";
import { importBackup } from "./api";

afterEach(() => vi.unstubAllGlobals());

it("reports upload progress separately from the completed restore", async () => {
  const upload: {
    onprogress?: (event: { lengthComputable: boolean; loaded: number; total: number }) => void;
    onload?: () => void;
  } = {};
  const request = {
    upload, open: vi.fn(), send: vi.fn(), onload: () => {},
    status: 200, responseText: JSON.stringify({ imported: true })
  };
  vi.stubGlobal("XMLHttpRequest", function () { return request; });
  const progress = vi.fn();
  const result = importBackup(new File(["zip"], "backup.zip"), progress);
  expect(request.open).toHaveBeenCalledWith("POST", expect.stringContaining("/api/backup/import"));
  upload.onprogress?.({ lengthComputable: true, loaded: 2, total: 4 });
  upload.onload?.();
  expect(progress.mock.calls).toEqual([[0.5], [1]]);
  request.onload();
  expect(await result).toEqual({ imported: true });
});
