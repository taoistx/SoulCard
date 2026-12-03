const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const http = require("node:http");
const { spawn } = require("node:child_process");
const { once } = require("node:events");

// Run the actual Windows launchers from outside the project without opening user tabs.
const root = path.resolve(__dirname, "..");
const routes = [
  ["启动编辑器.cmd", "/editors.html"],
  ["启动Demo.cmd", "/index.html"],
  ["node-editor/启动节点编辑器.cmd", "/node-editor/index.html"],
  ["battle-scene-editor/启动战斗场景编辑器.cmd", "/battle-scene-editor/index.html"],
  ["npc-editor/启动剧情编辑器.cmd", "/npc-editor/index.html"],
];

(async () => {
  const temporary = fs.mkdtempSync(path.join(os.tmpdir(), "project-launcher-"));
  const stopFile = path.join(temporary, "stop");
  const settings = path.join(temporary, "settings.json");
  fs.writeFileSync(path.join(temporary, "sitecustomize.py"), `
import os
from pathlib import Path
import threading
from time import monotonic, sleep
import webbrowser
from http.server import ThreadingHTTPServer

def capture_browser(url):
    print("LAUNCHER_URL=" + url, flush=True)
    return True

webbrowser.open = capture_browser
original_serve = ThreadingHTTPServer.serve_forever

def bounded_serve(server, *args, **kwargs):
    run_until = monotonic() + 30
    stop_file = Path(os.environ["PROJECT_TEST_STOP_FILE"])
    def stop_when_requested():
        while monotonic() < run_until and not stop_file.exists():
            sleep(0.05)
        server.shutdown()

    threading.Thread(target=stop_when_requested, daemon=True).start()
    return original_serve(server, *args, **kwargs)

ThreadingHTTPServer.serve_forever = bounded_serve
`, "utf8");

  function launch(file, port) {
    const batch = path.resolve(root, file);
    assert.ok(fs.readFileSync(batch).includes(Buffer.from("\r\n")), "Windows batch must use CRLF");
    const child = spawn(process.env.ComSpec || "cmd.exe", ["/d", "/c", batch, "--port", String(port), "--settings-file", settings], {
      cwd: temporary, windowsHide: true,
      env: { ...process.env, PYTHONPATH: temporary, PYTHONIOENCODING: "utf-8", PROJECT_TEST_STOP_FILE: stopFile },
      stdio: ["pipe", "pipe", "pipe"],
    });
    child.stdin.end("\r\n");
    let output = "";
    const done = once(child, "close").then(([code]) => ({ code, output }));
    const opened = () => {
      let timeout;
      return Promise.race([
        new Promise((resolve) => {
          child.stdout.on("data", () => {
            const match = output.match(/LAUNCHER_URL=(http:\/\/127\.0\.0\.1:\d+\/[^\s]+)/);
            if (match) resolve(new URL(match[1]));
          });
        }),
        done.then((result) => { throw new Error(`Batch exited before opening its server: ${result.output}`); }),
        new Promise((_, reject) => { timeout = setTimeout(() => reject(new Error(`Batch startup timed out: ${output}`)), 10000); }),
      ]).finally(() => clearTimeout(timeout));
    };
    child.stdout.on("data", (chunk) => { output += chunk.toString(); });
    child.stderr.on("data", (chunk) => { output += chunk.toString(); });
    return { opened, done };
  }

  let primary, occupied;
  try {
    const [launcher, hub] = routes[0];
    primary = launch(launcher, 0);
    const firstUrl = await primary.opened();
    assert.equal(firstUrl.pathname, hub);
    const { origin, port } = firstUrl;
    assert.equal((await fetch(firstUrl)).status, 200);

    for (const [file, route] of routes) {
      const shortcut = launch(file, port);
      const url = await shortcut.opened();
      assert.equal(url.href, origin + route);
      const result = await shortcut.done;
      assert.equal(result.code, 0, result.output);
      assert.match(result.output, /Using project server:/);
      assert.equal((await fetch(url)).status, 200);
    }

    const response = await fetch(`${origin}/__dialogue_editor/documents`);
    assert.ok(Array.isArray((await response.json()).files));
    const scenes = await fetch(`${origin}/__node_editor/battle_scenes`);
    assert.ok((await scenes.json()).revision);

    occupied = http.createServer((_, res) => res.end('{"project_server":"other-checkout"}'));
    occupied.listen(0, "127.0.0.1");
    await once(occupied, "listening");
    const foreignPort = occupied.address().port;
    const conflict = await launch(launcher, foreignPort).done;
    assert.equal(conflict.code, 1, conflict.output);
    assert.match(conflict.output, /Port \d+ is unavailable for this project/);
    assert.doesNotMatch(conflict.output, /LAUNCHER_URL=/);

    fs.writeFileSync(stopFile, "");
    const result = await primary.done;
    assert.equal(result.code, 0, result.output);
    console.log("PASS: shared project launchers, page selection, same-project reuse and occupied-port handling");
  } finally {
    occupied?.close();
    fs.writeFileSync(stopFile, "");
    await primary?.done;
    fs.rmSync(temporary, { recursive: true, force: true });
  }
})().catch((error) => { console.error(error); process.exitCode = 1; });
