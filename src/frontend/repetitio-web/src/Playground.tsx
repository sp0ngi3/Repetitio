import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Decoration, EditorView, GutterMarker, gutter, keymap } from "@codemirror/view";
import { Terminal } from "lucide-react";
import { CodeEditor } from "./CodeEditor";
import { getPlaygroundStatus, playgroundRequest } from "./api";
import "./playground.css";

type Frame = { name: string; line: number; inSource: boolean };
type Variable = { name: string; value: string; variablesReference: number };
type Snapshot = { id: string; status: "running" | "paused" | "finished"; output: string; frames?: Frame[]; variables?: Variable[]; pause?: number };
type Action = "continue" | "next" | "stepIn" | "stepOut" | "stop" | "poll" | "breakpoints";

const consoleTemplate = `using System;

internal static class Program
{
    static void Main(string[] args)
    {
        Console.WriteLine("Hello, World!");
    }
}
`;

const OpenPlayground = createContext<((source?: string) => void) | null>(null);

export function PlaygroundProvider({ children }: { children: ReactNode }) {
  const [example, setExample] = useState<string | null>(null);
  return <OpenPlayground.Provider value={(source = consoleTemplate) => setExample(source)}>
    {children}
    {example !== null && <Playground source={example} close={() => setExample(null)} />}
  </OpenPlayground.Provider>;
}

export function PlaygroundButton({ source, floating = false, label }: { source?: string; floating?: boolean; label?: string }) {
  const open = useContext(OpenPlayground);
  if (!open) return null;
  return <button type="button" className={floating ? "playground-fab" : "secondary-button compact-button"}
    aria-label={label ?? "Open C# playground"} title={label ?? "Open C# playground"} onClick={() => open(source)}>
    <Terminal size={18} aria-hidden="true" />{!floating && (label ?? "Playground")}
  </button>;
}

function flashcardSnippets(text: string) {
  return Array.from(text.matchAll(/^[ \t]*```(?:csharp|c#|cs)[ \t]*\r?\n([\s\S]*?)^[ \t]*```[ \t]*(?=\r?$)/gim));
}

export function FlashcardPlaygroundLinks({ text }: { text: string }) {
  const snippets = flashcardSnippets(text);
  return <>{snippets.map((match, index) => <PlaygroundButton key={index} source={match[1].trimEnd()}
    label={snippets.length === 1 ? "Open code example" : `Open code example ${index + 1}`} />)}</>;
}

export function FlashcardText({ text }: { text: string }) {
  const snippets = flashcardSnippets(text);
  const parts: string[] = [];
  let end = 0;
  for (const match of snippets) {
    parts.push(text.slice(end, match.index).trim());
    end = match.index + match[0].length;
  }
  parts.push(text.slice(end).trim());
  return <span className="flashcard-readable-text">{parts.filter(Boolean).join("\n\n") || "See the code example."}</span>;
}

class BreakpointMarker extends GutterMarker {
  toDOM() {
    const marker = document.createElement("span");
    marker.textContent = "●";
    marker.className = "playground-breakpoint";
    return marker;
  }
}
const breakpointMarker = new BreakpointMarker();

function useBreakpointEditor(lines: number[], setLines: (lines: number[]) => void,
  toggle: (line: number) => void, activeLine: number | null = null) {
  const handlers = useRef({ setLines, toggle });
  handlers.current = { setLines, toggle };
  return useMemo(() => [
    EditorView.decorations.compute(["doc"], state => activeLine && activeLine <= state.doc.lines
      ? Decoration.set([Decoration.line({ class: "playground-current-line" }).range(state.doc.line(activeLine).from)])
      : Decoration.none),
    gutter({
      class: "playground-breakpoint-gutter",
      renderEmptyElements: true,
      initialSpacer: () => breakpointMarker,
      lineMarker: (view, line) => lines.includes(view.state.doc.lineAt(line.from).number) ? breakpointMarker : null,
      domEventHandlers: {
        mousedown: (view, line) => { handlers.current.toggle(view.state.doc.lineAt(line.from).number); return true; }
      }
    }),
    keymap.of([{ key: "F9", run: view => {
      handlers.current.toggle(view.state.doc.lineAt(view.state.selection.main.head).number);
      return true;
    } }]),
    EditorView.updateListener.of(update => {
      if (!update.docChanged || !lines.length) return;
      handlers.current.setLines(Array.from(new Set(lines.filter(line => line <= update.startState.doc.lines).map(line => {
        const from = update.startState.doc.line(line).from;
        return update.state.doc.lineAt(update.changes.mapPos(from, 1)).number;
      }))));
    })
  ], [lines, activeLine]);
}

function Playground({ source, close }: { source: string; close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [code, setCode] = useState(source);
  useEffect(() => {
    const element = dialog.current!;
    if (typeof element.showModal === "function") element.showModal();
    else element.setAttribute("open", "");

    const viewport = window.visualViewport;
    if (!viewport) return;
    const fit = () => {
      if (viewport.scale !== 1) return;
      element.style.setProperty("--playground-visible-height", viewport.height + "px");
      element.style.setProperty("--playground-visible-top", viewport.offsetTop + "px");
    };
    fit();
    viewport.addEventListener("resize", fit);
    viewport.addEventListener("scroll", fit);
    return () => {
      viewport.removeEventListener("resize", fit);
      viewport.removeEventListener("scroll", fit);
    };
  }, []);
  return <dialog ref={dialog} className="playground-dialog" aria-label="C# playground"
    onCancel={event => { event.preventDefault(); close(); }}>
    <DebuggerEditor code={code} onChange={setCode} close={close} />
  </dialog>;
}

interface DebuggerEditorProps {
  code: string;
  onChange: (source: string) => void;
  close?: () => void;
  editorId?: string;
  runAction?: ReactNode;
  prepareDebug?: (source: string) => Promise<{ source: string; lineOffset: number }>;
}

export function DebuggerEditor({ code, onChange, close, editorId, runAction, prepareDebug }: DebuggerEditorProps) {
  const workspace = useRef<HTMLDivElement>(null);
  const mapping = useRef<{ offset: number; lineCount: number } | null>(null);
  const [lines, setLines] = useState<number[]>([]);
  const [showDetails, setShowDetails] = useState(false);
  const [state, setState] = useState<Snapshot | null>(null);
  const [available, setAvailable] = useState<boolean | null>(null);
  const [error, setError] = useState("");
  const [working, setWorking] = useState(false);
  const alive = useRef(false);
  const pending = useRef(false);
  const poll = useRef<Promise<boolean> | null>(null);
  const session = useRef<string | null>(null);
  function editorLine(frame: Frame | undefined) {
    if (!frame?.inSource) return null;
    const line = frame.line - (mapping.current?.offset ?? 0);
    return line > 0 && (!mapping.current || line <= mapping.current.lineCount) ? line : null;
  }
  const activeLine = state?.status === "paused" ? editorLine(state.frames?.[0]) : null;

  useEffect(() => {
    alive.current = true;
    const focusFrame = window.requestAnimationFrame(() => {
      if (close && window.matchMedia?.("(pointer: fine)").matches) getEditorView()?.focus();
    });
    getPlaygroundStatus().then(result => { if (alive.current) setAvailable(result.available); })
      .catch(() => { if (alive.current) setAvailable(false); });
    const stop = () => {
      if (session.current) void playgroundRequest({ action: "stop", id: session.current }, true).catch(() => {});
    };
    window.addEventListener("pagehide", stop);
    return () => {
      alive.current = false;
      window.cancelAnimationFrame(focusFrame);
      stop();
      window.removeEventListener("pagehide", stop);
    };
  }, []);

  function apply(result: Snapshot) {
    session.current = result.status === "finished" ? null : result.id;
    setState(result);
  }

  async function send(payload: object, silent = false) {
    if (pending.current) return false;
    pending.current = true;
    if (!silent) { setWorking(true); setError(""); }
    try {
      const result = await playgroundRequest<Snapshot>(payload);
      if (alive.current) apply(result);
      else if (result.status !== "finished") void playgroundRequest({ action: "stop", id: result.id }, true).catch(() => {});
      return true;
    } catch (failure) {
      if (alive.current) {
        setError(failure instanceof Error ? failure.message : "The debugger stopped responding.");
        if (silent) { session.current = null; setState(null); }
      }
      return false;
    } finally {
      pending.current = false;
      if (alive.current && !silent) setWorking(false);
    }
  }

  async function command(action: Action, extra?: object) {
    if (action !== "poll" && poll.current) await poll.current;
    if (!session.current || !alive.current || pending.current) return false;
    const request = send({ id: session.current, action, ...extra }, action === "poll");
    if (action !== "poll") return request;
    poll.current = request;
    try { return await request; }
    finally { poll.current = null; }
  }

  async function start(debug: boolean) {
    if (session.current || pending.current || !available || !code.trim()) return;
    let source = code;
    mapping.current = null;
    if (prepareDebug) {
      pending.current = true;
      setWorking(true);
      setError("");
      try {
        const program = await prepareDebug(code);
        source = program.source;
        mapping.current = { offset: program.lineOffset, lineCount: code.split("\n").length };
      } catch (failure) {
        if (alive.current) {
          setError(failure instanceof Error ? failure.message : "Could not load the Basics tests.");
          setWorking(false);
        }
        return;
      } finally {
        pending.current = false;
      }
    }
    if (alive.current) void send({ action: "start", source, breakpoints: programLines(lines), debug });
  }

  function programLines(editorLines: number[]) {
    return editorLines.map(line => line + (mapping.current?.offset ?? 0));
  }

  useEffect(() => {
    if (state?.status !== "running" && state?.status !== "paused") return;
    const timer = window.setInterval(() => { void command("poll"); }, state.status === "paused" ? 1500 : 350);
    return () => window.clearInterval(timer);
  }, [state?.status, state?.id]);

  async function toggleBreakpoint(line: number) {
    if (working) return;
    const changed = lines.includes(line) ? lines.filter(value => value !== line) : [...lines, line];
    if (!session.current || await command("breakpoints", { breakpoints: programLines(changed) })) setLines(changed);
  }

  const editorExtension = useBreakpointEditor(lines, setLines, line => void toggleBreakpoint(line), activeLine);

  function getEditorView() {
    const content = workspace.current?.querySelector<HTMLElement>(".cm-content");
    return content ? EditorView.findFromDOM(content) : null;
  }

  useEffect(() => {
    if (activeLine === null) return;
    const frame = window.requestAnimationFrame(() => {
      const view = getEditorView();
      if (view && activeLine <= view.state.doc.lines) {
        view.dispatch({ effects: EditorView.scrollIntoView(view.state.doc.line(activeLine).from, { y: "center" }) });
      }
    });
    return () => window.cancelAnimationFrame(frame);
  }, [activeLine]);

  const paused = state?.status === "paused";
  const running = state?.status === "running" || paused;
  const showConsole = !!close || Boolean(state?.output);
  const hasDetails = showConsole || paused;
  return <div ref={workspace} className={close ? "playground-shell" : "playground-shell playground-inline"}
    onKeyDown={event => {
      if (event.defaultPrevented) return;
      const action = event.key === "F10" ? "next" : event.key === "F11" ? (event.shiftKey ? "stepOut" : "stepIn") : null;
      if (action) { event.preventDefault(); if (paused) void command(action); }
      if (event.key === "F5") { event.preventDefault(); if (paused) void command("continue"); else void start(true); }
    }}>
      {close && <header className="playground-header">
        <h2>C# playground</h2>
        <button type="button" className="secondary-button compact-button" onClick={close}>Close</button>
      </header>}
      <div className="playground-controls" role="group" aria-label="Debugger controls">
        {runAction}
        {running ? <>
          <button type="button" className="primary-button" disabled={working || !paused} title="Continue (F5)" onClick={() => void command("continue")}>Continue</button>
          <button type="button" className="secondary-button" disabled={working || !paused} title="Step over (F10)" onClick={() => void command("next")}>Step over</button>
          <button type="button" className="secondary-button" disabled={working || !paused} title="Step into (F11)" onClick={() => void command("stepIn")}>Step into</button>
          <button type="button" className="secondary-button" disabled={working || !paused} title="Step out (Shift+F11)" onClick={() => void command("stepOut")}>Step out</button>
          <button type="button" className="danger-button" disabled={working} onClick={() => void command("stop")}>Stop</button>
        </> : <>
          {!runAction && <button type="button" className="primary-button" disabled={working || !available || !code.trim()} onClick={() => void start(false)}>Run</button>}
          <button type="button" className="secondary-button" disabled={working || !available || !code.trim()} title="Debug (F5)" onClick={() => void start(true)}>{prepareDebug ? "Debug tests" : "Debug"}</button>
        </>}
        <button type="button" className="secondary-button" aria-label="Toggle breakpoint" title="Toggle breakpoint on the current line (F9)" disabled={working} onClick={() => {
          const view = getEditorView();
          if (view) void toggleBreakpoint(view.state.doc.lineAt(view.state.selection.main.head).number);
        }}>Breakpoint</button>
        {hasDetails && <button type="button" className="secondary-button playground-view-button"
          aria-pressed={showDetails} onClick={() => setShowDetails(current => !current)}>
          {showDetails ? "Code" : "Console & variables"}
        </button>}
      </div>
      <p className="playground-status" role="status">{available === false ? "The C# worker is unavailable."
        : available === null ? "Connecting to the C# worker…"
        : working && !running ? "Building C#…" : activeLine ? `Paused at line ${activeLine}`
        : paused ? (prepareDebug ? "Paused in the test harness" : "Paused") : running ? "Running…" : state?.status === "finished" ? "Finished" : "Click the gutter or press F9 to set a breakpoint."}
        {lines.length > 0 && ` · Breakpoints: ${[...lines].sort((a, b) => a - b).join(", ")}`}</p>
      {error && <p className="error-banner" role="alert">{error}</p>}
      <div className={showDetails && hasDetails ? "playground-workspace playground-show-inspector" : "playground-workspace"}>
        <CodeEditor id={editorId} language="csharp" value={code} onChange={onChange} disabled={working || running}
          compact allowExpand={false} wrapByDefault
          extension={editorExtension} label={editorId ? "Code" : "C# source code"}
          placeholder={prepareDebug ? "Write your solution here." : "Write a C# console program."} />
        {hasDetails && <aside className="playground-inspector" aria-label="Execution details">
          {showConsole && <section><h3>Console</h3><pre>{state?.output || "No output yet."}</pre></section>}
          {paused && <section key={state.pause}><h3>Variables</h3>
            <VariableList values={state.variables ?? []} id={state.id} />
            <h3>Call stack</h3>
            <ol>{state.frames?.map((frame, index) => <li key={index}>{frame.name}{editorLine(frame) !== null ? ` · line ${editorLine(frame)}` : ""}</li>)}</ol>
          </section>}
        </aside>}
      </div>
  </div>;
}

function VariableList({ values, id }: { values: Variable[]; id: string }) {
  return values.length ? <ul>{values.map((value, index) => <VariableNode key={index} variable={value} id={id} />)}</ul> : <p>No variables.</p>;
}

function VariableNode({ variable, id }: { variable: Variable; id: string }) {
  const [children, setChildren] = useState<Variable[] | null>(null);
  const [error, setError] = useState("");
  const label = <><strong>{variable.name}</strong> = <code>{variable.value}</code></>;
  return <li>{!variable.variablesReference ? label : <details onToggle={event => {
    if (event.currentTarget.open && !children) {
      void playgroundRequest<{ variables: Variable[] }>({ action: "variables", id, reference: variable.variablesReference })
        .then(result => { setChildren(result.variables); setError(""); })
        .catch(failure => setError(failure.message));
    }
  }}><summary>{label}</summary>{error || (children ? <VariableList values={children} id={id} /> : "Loading…")}</details>}</li>;
}
