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

const OpenPlayground = createContext<((source?: string, lines?: number[]) => void) | null>(null);

export function PlaygroundProvider({ children }: { children: ReactNode }) {
  const [example, setExample] = useState<{ source: string; lines: number[] } | null>(null);
  return <OpenPlayground.Provider value={(source = consoleTemplate, lines = []) => setExample({ source, lines })}>
    {children}
    {example && <Playground source={example.source} initialLines={example.lines} close={() => setExample(null)} />}
  </OpenPlayground.Provider>;
}

export function PlaygroundButton({ source, floating = false }: { source?: string; floating?: boolean }) {
  const open = useContext(OpenPlayground);
  if (!open) return null;
  return <button type="button" className={floating ? "playground-fab" : "secondary-button compact-button"}
    aria-label="Open C# playground" title="Open C# playground" onClick={() => open(source)}>
    <Terminal size={18} aria-hidden="true" />{!floating && "Playground"}
  </button>;
}

export function PlaygroundFromBasics({ load, disabled, lines }: {
  load: () => Promise<{ source: string; lineOffset: number }>; disabled: boolean; lines: number[];
}) {
  const open = useContext(OpenPlayground);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  if (!open) return null;
  return <>
    <button type="button" className="secondary-button compact-button" disabled={disabled || loading} onClick={async () => {
      setLoading(true);
      setError("");
      try {
        const { source, lineOffset } = await load();
        open(source, lines.map(line => line + lineOffset));
      }
      catch (failure) { setError(failure instanceof Error ? failure.message : "Could not load the Basics tests."); }
      finally { setLoading(false); }
    }}>Debug tests</button>
    {error && <span role="alert">{error}</span>}
  </>;
}

function flashcardSnippets(text: string) {
  return Array.from(text.matchAll(/^[ \t]*```(?:csharp|c#|cs)[ \t]*\r?\n([\s\S]*?)^[ \t]*```[ \t]*(?=\r?$)/gim));
}

export function FlashcardPlaygroundLinks({ text }: { text: string }) {
  return <>{flashcardSnippets(text).map((match, index) => <PlaygroundButton key={index} source={match[1].trimEnd()} />)}</>;
}

export function FlashcardCode({ text }: { text: string }) {
  const snippets = flashcardSnippets(text);
  if (!snippets.length) return <strong>{text}</strong>;
  let end = 0;
  return <span className="flashcard-code-content">
    {snippets.map((match, index) => {
      const before = text.slice(end, match.index);
      end = match.index + match[0].length;
      return <span className="flashcard-code-example" key={index}>
        {before.trim() && <strong>{before.trim()}</strong>}
        <code>{match[1].trimEnd()}</code>
      </span>;
    })}
    {text.slice(end).trim() && <strong>{text.slice(end).trim()}</strong>}
  </span>;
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

export function useBreakpointEditor(lines: number[], setLines: (lines: number[]) => void,
  toggle: (line: number) => void, activeLine: number | null = null) {
  const handlers = useRef({ setLines, toggle });
  handlers.current = { setLines, toggle };
  return useMemo(() => [
    EditorView.decorations.compute(["doc"], state => activeLine && activeLine <= state.doc.lines
      ? Decoration.set([Decoration.line({ class: "playground-current-line" }).range(state.doc.line(activeLine).from)])
      : Decoration.none),
    gutter({
      class: "playground-breakpoint-gutter",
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

function Playground({ source, initialLines, close }: { source: string; initialLines: number[]; close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [code, setCode] = useState(source);
  const [lines, setLines] = useState(initialLines);
  const [state, setState] = useState<Snapshot | null>(null);
  const [available, setAvailable] = useState<boolean | null>(null);
  const [error, setError] = useState("");
  const [working, setWorking] = useState(false);
  const alive = useRef(false);
  const pending = useRef(false);
  const poll = useRef<Promise<boolean> | null>(null);
  const session = useRef<string | null>(null);
  const activeLine = state?.status === "paused" && state.frames?.[0]?.inSource ? state.frames[0].line : null;

  useEffect(() => {
    alive.current = true;
    const element = dialog.current!;
    if (typeof element.showModal === "function") element.showModal();
    else element.setAttribute("open", "");
    getPlaygroundStatus().then(result => { if (alive.current) setAvailable(result.available); })
      .catch(() => { if (alive.current) setAvailable(false); });
    const stop = () => {
      if (session.current) void playgroundRequest({ action: "stop", id: session.current }, true).catch(() => {});
    };
    window.addEventListener("pagehide", stop);
    return () => {
      alive.current = false;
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

  function start(debug: boolean) {
    if (!session.current && available && code.trim()) void send({ action: "start", source: code, breakpoints: lines, debug });
  }

  useEffect(() => {
    if (state?.status !== "running" && state?.status !== "paused") return;
    const timer = window.setInterval(() => { void command("poll"); }, state.status === "paused" ? 1500 : 350);
    return () => window.clearInterval(timer);
  }, [state?.status, state?.id]);

  async function toggleBreakpoint(line: number) {
    const changed = lines.includes(line) ? lines.filter(value => value !== line) : [...lines, line];
    if (!session.current || await command("breakpoints", { breakpoints: changed })) setLines(changed);
  }

  const editorExtension = useBreakpointEditor(lines, setLines, line => void toggleBreakpoint(line), activeLine);

  function getEditorView() {
    const content = dialog.current?.querySelector<HTMLElement>(".cm-content");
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
  return <dialog ref={dialog} className="playground-dialog" onCancel={event => { event.preventDefault(); close(); }}
    aria-label="C# playground"
    onKeyDown={event => {
      if (event.defaultPrevented) return;
      const action = event.key === "F10" ? "next" : event.key === "F11" ? (event.shiftKey ? "stepOut" : "stepIn") : null;
      if (action) { event.preventDefault(); if (paused) void command(action); }
      if (event.key === "F5") { event.preventDefault(); if (paused) void command("continue"); else start(true); }
    }}>
    <div className="panel-heading"><h2>C# playground</h2>
      <button type="button" className="secondary-button compact-button" onClick={close}>Close</button>
    </div>
    {available === false && <p role="status">The isolated C# worker is unavailable. Check your Docker Compose services.</p>}
    <div className="playground-controls" role="toolbar" aria-label="Debugger controls">
      <button type="button" disabled={working || running || !available || !code.trim()} onClick={() => start(false)}>Run</button>
      <button type="button" disabled={working || running || !available || !code.trim()} onClick={() => start(true)}>Debug (F5)</button>
      <button type="button" disabled={working} onClick={() => {
        const view = getEditorView();
        if (view) void toggleBreakpoint(view.state.doc.lineAt(view.state.selection.main.head).number);
      }}>Toggle breakpoint (F9)</button>
      <button type="button" disabled={working || !paused} onClick={() => void command("continue")}>Continue</button>
      <button type="button" disabled={working || !paused} onClick={() => void command("next")}>Step over (F10)</button>
      <button type="button" disabled={working || !paused} onClick={() => void command("stepIn")}>Step into (F11)</button>
      <button type="button" disabled={working || !paused} onClick={() => void command("stepOut")}>Step out</button>
      <button type="button" disabled={working || !running} onClick={() => void command("stop")}>Stop</button>
    </div>
    <p className="playground-status" role="status">{working && !running ? "Building C#…" : activeLine ? `Paused at line ${activeLine}` : state?.status ?? "Click the gutter or press F9 to set a breakpoint."}
      {lines.length > 0 && ` · Breakpoints: ${[...lines].sort((a, b) => a - b).join(", ")}`}</p>
    {error && <p role="alert">{error}</p>}
    <CodeEditor language="csharp" value={code} onChange={setCode} disabled={working || running}
      allowExpand={false} extension={editorExtension} label="C# source code" placeholder="Write a C# console program." />
    <div className="playground-inspector">
      <section><h3>Console</h3><pre>{state?.output || "No output yet."}</pre></section>
      {paused && <section key={state.pause}><h3>Variables</h3>
        <VariableList values={state.variables ?? []} id={state.id} />
        <h3>Call stack</h3>
        <ol>{state.frames?.map((frame, index) => <li key={index}>{frame.name}{frame.line > 0 && ` · line ${frame.line}`}</li>)}</ol>
      </section>}
    </div>
  </dialog>;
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
