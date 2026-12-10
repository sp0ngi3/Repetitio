import { fireEvent, render, screen, within } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { DebuggerEditor, FlashcardText, FlashcardPlaygroundLinks, PlaygroundButton, PlaygroundProvider } from "./Playground";
import { WikiMarkdownContent } from "./WikiMarkdownContent";
import { playgroundRequest } from "./api";

vi.mock("./api", async (importOriginal) => ({
  ...await importOriginal<typeof import("./api")>(),
  getPlaygroundStatus: async () => ({ available: true }),
  playgroundRequest: vi.fn()
}));

const source = "int count = 11;\nConsole.WriteLine(count);";
const fence = "```csharp\n" + source + "\n```";

it("opens the editable C# snippet from Wiki and leaves other languages alone", async () => {
  render(<PlaygroundProvider>
    <WikiMarkdownContent source={fence + "\n\n```python\nprint(11)\n```"} />
  </PlaygroundProvider>);
  fireEvent.click(await screen.findByRole("button", { name: "Open C# playground" }));
  const playground = screen.getByRole("dialog", { name: "C# playground" });
  const editor = within(playground).getByLabelText("C# source code");
  expect(editor).toHaveTextContent("Console.WriteLine(count);");
  fireEvent.click(within(playground).getByRole("button", { name: "Close" }));
  expect(screen.queryByRole("dialog")).toBeNull();
});

it("keeps an existing plain answer and opens a fenced answer without changing its prose", async () => {
  const answer = "A counter records the number of items.";
  render(<PlaygroundProvider>
    <FlashcardText text={answer} />
    <FlashcardPlaygroundLinks text={answer} />
    <FlashcardText text={fence} />
    <FlashcardPlaygroundLinks text={fence} />
  </PlaygroundProvider>);
  expect(screen.getByText(answer)).toBeInTheDocument();
  expect(screen.queryByText("Console.WriteLine(count);")).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Open code example" }));
  expect(screen.getByLabelText("C# source code")).toHaveTextContent("int count = 11;");
});

it("opens the standalone editor with an explicit Main method", async () => {
  render(<PlaygroundProvider><PlaygroundButton floating /></PlaygroundProvider>);
  fireEvent.click(screen.getByRole("button", { name: "Open C# playground" }));
  expect(screen.getByLabelText("C# source code")).toHaveTextContent("static void Main(string[] args)");
  await screen.findByRole("button", { name: "Close" });
});

it("debugs Basics inline and maps breakpoints and paused lines between the submission and test program", async () => {
  const program = "// Harness prefix\n" + source;
  const prepareDebug = vi.fn(async () => ({ source: program, lineOffset: 1 }));
  vi.mocked(playgroundRequest).mockResolvedValueOnce({ id: "basics", status: "paused", output: "",
    frames: [{ name: "Solution", line: 2, inSource: true }] }).mockResolvedValueOnce({ status: "finished", output: "" });
  render(<DebuggerEditor code={source} onChange={vi.fn()} prepareDebug={prepareDebug}
    runAction={<button type="button">Run tests</button>} />);
  await screen.findByText(/Click the gutter/);
  expect(screen.queryByRole("complementary", { name: "Execution details" })).toBeNull();
  expect(screen.getByRole("button", { name: "Wrap lines" })).toHaveAttribute("aria-pressed", "true");
  fireEvent.click(screen.getByRole("button", { name: "Toggle breakpoint" }));
  fireEvent.click(screen.getByRole("button", { name: "Debug tests" }));
  expect(await screen.findByText(/Paused at line 1/)).toBeInTheDocument();
  expect(screen.getByRole("heading", { name: "Variables" })).toBeInTheDocument();
  expect(screen.queryByRole("heading", { name: "Console" })).not.toBeInTheDocument();
  expect(prepareDebug).toHaveBeenCalledWith(source);
  expect(playgroundRequest).toHaveBeenLastCalledWith({
    action: "start", source: program, breakpoints: [2], debug: true
  });
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(screen.getByRole("button", { name: "Run tests" })).toBeEnabled();
  fireEvent.click(screen.getByRole("button", { name: "Stop" }));
  await screen.findByText(/Finished/);
});

it("shows stepping controls when debugging and returns to Run after execution", async () => {
  vi.mocked(playgroundRequest)
    .mockResolvedValueOnce({ id: "debug-id", status: "paused", output: "", pause: 1,
      frames: [{ name: "Main", line: 2, inSource: true }] })
    .mockResolvedValueOnce({ id: "debug-id", status: "finished", output: "11" });
  render(<PlaygroundProvider><PlaygroundButton source={source} /></PlaygroundProvider>);
  fireEvent.click(screen.getByRole("button", { name: "Open C# playground" }));
  const dialog = within(screen.getByRole("dialog"));
  await dialog.findByText(/Click the gutter/);
  expect(dialog.queryByRole("button", { name: "Step over" })).toBeNull();
  fireEvent.click(dialog.getByRole("button", { name: "Debug" }));
  fireEvent.click(await dialog.findByRole("button", { name: "Step over" }));
  expect(playgroundRequest).toHaveBeenLastCalledWith({ id: "debug-id", action: "next" });
  expect(await dialog.findByText("11")).toBeInTheDocument();
  expect(dialog.getByRole("button", { name: "Run" })).toBeEnabled();
});
