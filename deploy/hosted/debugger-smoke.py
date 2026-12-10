"""Verify the playground protocol with the same container restrictions as production."""

import http.client
import json
import os
import socket
import subprocess
import tempfile
import time


class UnixHttp(http.client.HTTPConnection):
    def __init__(self, path):
        super().__init__("localhost", timeout=40)
        self.path = path

    def connect(self):
        self.sock = socket.socket(socket.AF_UNIX)
        self.sock.settimeout(self.timeout)
        self.sock.connect(self.path)


def verify(path):
    def action(name, **arguments):
        connection = UnixHttp(path)
        try:
            connection.request("POST", "/", json.dumps({"action": name, **arguments}),
                               {"Content-Type": "application/json"})
            response = connection.getresponse()
            payload = json.load(response)
            assert response.status == 200, (response.status, payload)
            return payload
        finally:
            connection.close()

    def wait(state, expected):
        start = time.monotonic()
        while state["status"] == "running" and time.monotonic() - start < 10:
            time.sleep(0.1)
            state = action("poll", id=state["id"])
        assert state["status"] == expected, state
        return state

    sample = """int count = 10;
count = AddOne(count);
Console.WriteLine(count);

static int AddOne(int input)
{
    int result = input + 1;
    return result;
}
"""
    state = wait(action("start", source=sample, breakpoints=[2], debug=True), "paused")
    identifier = state["id"]
    assert state["frames"][0]["line"] == 2, state
    assert any(value["name"] == "count" and value["value"] == "10" for value in state["variables"]), state
    state = wait(action("stepIn", id=identifier), "paused")
    assert state["frames"][0]["line"] in (6, 7), state
    if state["frames"][0]["line"] == 6:
        state = wait(action("next", id=identifier), "paused")
        assert state["frames"][0]["line"] == 7, state
    state = wait(action("next", id=identifier), "paused")
    assert state["frames"][0]["line"] == 8, state
    assert any(value["name"] == "result" and value["value"] == "11" for value in state["variables"]), state
    wait(action("stepOut", id=identifier), "paused")
    state = wait(action("continue", id=identifier), "finished")
    assert state["output"].strip() == "11", state


with tempfile.TemporaryDirectory() as directory:
    path = os.path.join(directory, "debug.sock")
    with subprocess.Popen(["python3", "/opt/debugger.py", path]) as worker:
        try:
            deadline = time.monotonic() + 5
            while not os.path.exists(path) and time.monotonic() < deadline:
                time.sleep(0.05)
            verify(path)
            if worker.wait(timeout=5) != 0:
                raise RuntimeError("The debugger worker did not exit cleanly.")
        finally:
            if worker.poll() is None:
                worker.terminate()

print("C# playground breakpoint, step in/over/out, variables and console verified.", flush=True)
