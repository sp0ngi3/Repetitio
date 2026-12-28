"""C# playground worker. The only host mount contains its private API socket."""

import json
import os
import queue
import secrets
import signal
import socketserver
import subprocess
import sys
import tempfile
import threading
import time
from http.server import BaseHTTPRequestHandler
from pathlib import Path

MAX_MESSAGE = 256 * 1024
MAX_OUTPUT = 16 * 1024
BUILD_TIMEOUT_SECONDS = 40
SESSION_SECONDS = 300
JOB_UID = 1654
JOB_USER = {"user": JOB_UID, "group": JOB_UID, "extra_groups": [], "umask": 0o022}
PROJECT = """<Project Sdk="Microsoft.NET.Sdk"><PropertyGroup>
<OutputType>Exe</OutputType><TargetFramework>net10.0</TargetFramework>
<ImplicitUsings>enable</ImplicitUsings><Nullable>enable</Nullable>
</PropertyGroup></Project>"""


class DebugSession:
    def __init__(self):
        self.id = secrets.token_hex(24)
        self.deadline = time.monotonic() + SESSION_SECONDS
        self.directory = Path(tempfile.mkdtemp(dir="/tmp"))
        self.messages = queue.Queue(maxsize=256)
        self.responses = {}
        self.sequence = 0
        self.process = None
        self.output = ""
        self.state = {"status": "running", "frames": [], "variables": [], "pause": 0}
        self.thread = None

    def close(self):
        if self.process is not None:
            try:
                os.killpg(self.process.pid, signal.SIGKILL)
            except ProcessLookupError:
                pass
            self.process.wait(timeout=2)
            self.process.stdin.close()
            self.process.stdout.close()

    def start(self, code, breakpoints, debug):
        directory = self.directory
        self.source = directory / "Program.cs"
        self.source.write_text(code, encoding="utf-8")
        project = directory / "Playground.csproj"
        project.write_text(PROJECT, encoding="utf-8")
        os.chown(self.source, JOB_UID, JOB_UID)
        os.chown(project, JOB_UID, JOB_UID)
        directory.chmod(0o711)  # subprocess changes cwd before dropping its privileges.
        os.chown(directory, JOB_UID, JOB_UID)
        with tempfile.TemporaryFile(dir="/tmp") as log:
            build = subprocess.run(
                ["dotnet", "build", "--nologo", "--verbosity", "quiet", "--disable-build-servers",
                 "-p:RestoreSources=/opt", "-p:NuGetAudit=false"],
                cwd=directory, stdout=log, stderr=subprocess.STDOUT, timeout=BUILD_TIMEOUT_SECONDS, **JOB_USER,
            )
            if build.returncode:
                log.seek(0)
                self.output = log.read(MAX_OUTPUT).decode(errors="replace").replace(str(directory) + "/", "")
                self.state["status"] = "finished"
                return
        self.process = subprocess.Popen(
            ["/opt/netcoredbg/netcoredbg", "--interpreter=vscode"],
            cwd=directory, stdin=subprocess.PIPE, stdout=subprocess.PIPE,
            stderr=subprocess.DEVNULL, start_new_session=True, **JOB_USER,
        )
        threading.Thread(target=self.read_messages, daemon=True).start()
        self.request("initialize", {"adapterID": "coreclr", "linesStartAt1": True, "columnsStartAt1": True})
        self.wait_for(lambda message: message.get("event") == "initialized", "initialized")
        program = directory / "bin/Debug/net10.0/Playground.dll"
        launch = self.send("launch", {"program": str(program), "cwd": str(directory), "justMyCode": True,
                                      "stopAtEntry": debug and not breakpoints})
        self.breakpoints(breakpoints if debug else [])
        self.request("configurationDone", {})
        self.response(launch, "launch")

    def read_messages(self):
        try:
            stream = self.process.stdout
            while line := stream.readline(4096):
                length = 0
                while line.strip():
                    if line.lower().startswith(b"content-length:"):
                        length = int(line.split(b":", 1)[1])
                    line = stream.readline(4096)
                if not 0 < length <= MAX_MESSAGE:
                    raise ValueError("Invalid debugger message size")
                self.messages.put_nowait(json.loads(stream.read(length)))
        except (ValueError, OSError, queue.Full):
            if self.process.poll() is None:
                self.process.kill()
        finally:
            try:
                self.messages.put_nowait(None)
            except queue.Full:
                pass

    def send(self, command, arguments):
        self.sequence += 1
        body = json.dumps(dict(seq=self.sequence, type="request", command=command, arguments=arguments)).encode()
        self.process.stdin.write(f"Content-Length: {len(body)}\r\n\r\n".encode() + body)
        self.process.stdin.flush()
        return self.sequence

    def wait_for(self, matches, description):
        deadline = time.monotonic() + 5
        try:
            while (remaining := deadline - time.monotonic()) > 0:
                message = self.messages.get(timeout=remaining)
                if message is None:
                    raise RuntimeError("The debugger adapter exited.")
                if matches(message):
                    return message
                if message.get("type") == "response":
                    self.responses[message["request_seq"]] = message
                else:
                    self.event(message)
        except queue.Empty:
            pass
        raise TimeoutError(f"Debugger timed out during {description}.")

    def response(self, sequence, command):
        message = self.responses.pop(sequence, None)
        if message is None:
            message = self.wait_for(lambda value: value.get("request_seq") == sequence, command)
        if not message.get("success"):
            raise ValueError(message.get("message", "Debugger command failed."))
        return message.get("body", {})

    def request(self, command, arguments):
        return self.response(self.send(command, arguments), command)

    def event(self, message):
        name = message.get("event") if message else "terminated"
        body = message.get("body", {}) if message else {}
        if name == "output" and body.get("category") in {"stdout", "stderr"}:
            self.output = (self.output + body.get("output", ""))[-MAX_OUTPUT:]
        if name == "stopped":
            self.thread = body["threadId"]
            self.state["status"] = "paused"
            self.state["pause"] += 1
        if name == "terminated":
            self.state["status"] = "finished"

    def breakpoints(self, lines):
        return self.request("setBreakpoints", {"source": {"path": str(self.source)},
                                              "breakpoints": [{"line": line} for line in lines]})

    def snapshot(self):
        while not self.messages.empty():
            self.event(self.messages.get_nowait())
        if self.state["status"] == "paused" and not self.state["frames"]:
            trace = self.request("stackTrace", {"threadId": self.thread, "levels": 20})
            frames = trace["stackFrames"]
            self.state["frames"] = [
                {"name": frame["name"], "line": frame["line"],
                 "inSource": frame.get("source", {}).get("path") == str(self.source)}
                for frame in frames[:20]
            ]
            if frames:
                scopes = self.request("scopes", {"frameId": frames[0]["id"]})["scopes"]
                self.state["variables"] = [
                    variable for scope in scopes[:8] for variable in self.variables(scope["variablesReference"])
                ][:80]
        return {"id": self.id, "output": self.output, **self.state}

    def variables(self, reference):
        variables = self.request("variables", {"variablesReference": reference, "count": 100})["variables"]
        return [{"name": item["name"][:128], "value": item["value"][:256],
                 "variablesReference": item.get("variablesReference", 0)} for item in variables[:80]]


def parse_lines(value):
    if not isinstance(value, list) or len(value) > 500 or any(type(line) is not int or line < 1 for line in value):
        raise ValueError("Invalid breakpoint lines.")
    return sorted(set(value))


class Handler(BaseHTTPRequestHandler):
    def address_string(self):
        return "local"

    def setup(self):
        self.request.settimeout(4)
        super().setup()

    def reply(self, status, result):
        data = json.dumps(result, ensure_ascii=False).encode(errors="replace")
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self):
        self.reply(200, {"available": True})

    def do_POST(self):
        try:
            length = int(self.headers.get("Content-Length", 0))
            if not 0 < length <= MAX_MESSAGE:
                return self.reply(413, {"error": "Playground request is too large."})
            payload = json.loads(self.rfile.read(length))
            if not isinstance(payload, dict):
                raise ValueError("Invalid playground request.")
            status, data = self.dispatch(payload)
        except ValueError as error:
            status, data = 400, {"error": str(error)[:2000]}
        except TimeoutError as error:
            self.log_error("%s", str(error))
            self.server.reset()
            status, data = 503, {"error": str(error)}
        except (OSError, subprocess.SubprocessError, RuntimeError) as error:
            self.log_error("Debugger request failed (%s, errno=%s)", type(error).__name__, getattr(error, "errno", None))
            self.server.reset()
            status, data = 503, {"error": "The debugger stopped responding. Start a new session."}
        self.reply(status, data)

    def dispatch(self, payload):
        session = self.server.session
        action = payload.get("action")
        if action == "start":
            code = payload.get("source")
            lines = parse_lines(payload.get("breakpoints", []))
            if not isinstance(code, str) or not code.strip() or len(code) > 128_000:
                raise ValueError("C# source must contain 1–128,000 characters.")
            if session:
                return 409, {"error": "A playground session is already active. Close it or wait for it to expire."}
            session = self.server.session = DebugSession()
            try:
                session.start(code, lines, payload.get("debug") is True)
            except ValueError:
                self.server.reset()
                raise
        elif not session or not secrets.compare_digest(session.id, str(payload.get("id", ""))):
            return 404, {"error": "This playground session has expired."}
        elif action == "stop":
            self.server.reset()
            return 200, {"status": "finished", "output": session.output}
        elif action == "breakpoints":
            session.breakpoints(parse_lines(payload.get("breakpoints")))
        elif action == "variables":
            reference = payload.get("reference")
            if session.state["status"] != "paused" or type(reference) is not int or reference < 1:
                raise ValueError("Variables are available only while paused.")
            return 200, {"variables": session.variables(reference)}
        elif action in ("continue", "next", "stepIn", "stepOut"):
            if session.state["status"] != "paused":
                raise ValueError("Execution must be paused first.")
            session.state.update(status="running", frames=[], variables=[])
            session.request(action, {"threadId": session.thread})
        elif action != "poll":
            raise ValueError("Unknown playground action.")
        data = session.snapshot()
        if data["status"] == "finished":
            self.server.reset()
        return 200, data


class Server(socketserver.UnixStreamServer):
    session = None
    recycle = False

    def reset(self):
        session, self.session = self.session, None
        if session:
            self.recycle = True
            session.close()

    def service_actions(self):
        if self.session and time.monotonic() >= self.session.deadline:
            self.reset()
        if self.recycle:
            # A fresh container process removes descendants that escaped the debugger's process group.
            raise SystemExit(0)


if __name__ == "__main__":
    path = sys.argv[1] if len(sys.argv) > 1 else "/run/repetitio-debugger/debug.sock"
    os.umask(0o077)
    Path(path).unlink(missing_ok=True)
    with Server(path, Handler) as server:
        server.serve_forever()
