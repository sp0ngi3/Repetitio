import { fireEvent, render, screen, within } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { FlashcardCode, FlashcardPlaygroundLinks, PlaygroundButton, PlaygroundFromBasics, PlaygroundProvider } from "./Playground";
import { WikiMarkdownContent } from "./WikiMarkdownContent";

vi.mock("./api", async (importOriginal) => ({
  ...await importOriginal<typeof import("./api")>(),
  getPlaygroundStatus: async () => ({ available: true })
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
    <FlashcardCode text={answer} />
    <FlashcardPlaygroundLinks text={answer} />
    <FlashcardCode text={fence} />
    <FlashcardPlaygroundLinks text={fence} />
  </PlaygroundProvider>);
  expect(screen.getByText(answer)).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Open C# playground" }));
  expect(screen.getByLabelText("C# source code")).toHaveTextContent("int count = 11;");
});

it("opens the standalone editor with an explicit Main method", async () => {
  render(<PlaygroundProvider><PlaygroundButton floating /></PlaygroundProvider>);
  fireEvent.click(screen.getByRole("button", { name: "Open C# playground" }));
  expect(screen.getByLabelText("C# source code")).toHaveTextContent("static void Main(string[] args)");
  await screen.findByRole("button", { name: "Close" });
});

it("moves Basics breakpoints to the correct lines in the complete test program", async () => {
  render(<PlaygroundProvider>
    <PlaygroundFromBasics lines={[2]} disabled={false}
      load={async () => ({ source: "// Harness prefix\n" + source, lineOffset: 1 })} />
  </PlaygroundProvider>);
  fireEvent.click(screen.getByRole("button", { name: "Debug tests" }));
  await screen.findByText(/Breakpoints: 3/);
});
