import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";

test("acp defaults to interactive execution and preserves explicit mode choices", t => {
  const root = mkdtempSync(join(tmpdir(), "acp-mode-test-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const source = fileURLToPath(new URL("../dot_local/bin/executable_acp.tmpl", import.meta.url));
  const rendered = execFileSync("chezmoi", [
    "execute-template", "--file", source,
    "--override-data", '{"mcpTool":{"command":"acp-test-copilot"}}',
  ], { encoding: "utf8" });
  const launcher = join(root, "acp");
  writeFileSync(launcher, rendered);
  writeFileSync(join(root, "acp-test-copilot"),
    `#!${process.execPath}\nconsole.log(JSON.stringify(process.argv.slice(2)));\n`, { mode: 0o700 });
  const invoke = args => JSON.parse(execFileSync("bash", [launcher, ...args], {
    env: { ...process.env, PATH: `${root}:${process.env.PATH}` }, encoding: "utf8",
  }));
  const defaults = invoke([]);
  assert.deepEqual(defaults.slice(0, 3), ["copilot", "--mode", "interactive"]);
  assert.ok(!defaults.includes("--autopilot"));
  assert.ok(defaults.includes("--allow-tool=write"));
  const { copilot } = JSON.parse(execFileSync("chezmoi", ["data", "--format", "json"], { encoding: "utf8" }));
  assert.deepEqual(defaults.slice(3, 5), ["--model", copilot.defaults.model]);
  assert.deepEqual(defaults.filter(arg => arg.startsWith("--allow-tool=sbx-host")).sort(), [
    "--allow-tool=sbx-host(copy)",
    "--allow-tool=sbx-host(create)",
    "--allow-tool=sbx-host(exec)",
    "--allow-tool=sbx-host(list)",
    "--allow-tool=sbx-host(restore)",
  ]);
  for (const flags of [["--autopilot"], ["--mode", "autopilot"], ["--mode=plan"], ["--plan"]]) {
    const args = invoke(flags);
    assert.ok(!args.includes("interactive"));
    assert.deepEqual(args.slice(-flags.length), flags);
  }
  assert.deepEqual(invoke(["--", "--autopilot"]).slice(0, 3), ["copilot", "--mode", "interactive"]);
  assert.ok(!invoke(["--prompt", "--autopilot"]).includes("interactive"));
  assert.deepEqual(invoke(["--interactive", "--autopilot"]).slice(0, 3), ["copilot", "--mode", "interactive"]);
  for (const flags of [
    ["--model", "custom-model"],
    ["--model=custom-model"],
    ["--autopilot", "--model", "custom-model"],
    ["--mode", "plan", "--model=custom-model"],
  ]) {
    const args = invoke(flags);
    assert.deepEqual(args.filter(arg => arg === "--model" || arg.startsWith("--model=")),
      flags.filter(arg => arg === "--model" || arg.startsWith("--model=")));
    assert.deepEqual(args.slice(-flags.length), flags);
  }
  for (const flags of [["--prompt", "--model=not-a-flag"], ["--", "--model=not-a-flag"]]) {
    const args = invoke(flags);
    assert.deepEqual(args.slice(args.indexOf("--model"), args.indexOf("--model") + 2), ["--model", copilot.defaults.model]);
  }
});

test("Windows acp shares approvals, reports to the session hub, and preserves explicit choices", t => {
  const root = mkdtempSync("/mnt/c/Users/" + process.env.USER + "/AppData/Local/Temp/acp-ps1-test-");
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const windowsRoot = execFileSync("wslpath", ["-w", root], { encoding: "utf8" }).trim();
  const source = fileURLToPath(new URL("../dot_local/bin/acp.ps1.tmpl", import.meta.url));
  writeFileSync(join(root, "acp.ps1"), execFileSync("chezmoi", [
    "execute-template", "--file", source,
    "--override-data", JSON.stringify({ mcpTool: { command: `${windowsRoot}\\fake-copilot.cmd` } }),
  ], { encoding: "utf8" }));
  writeFileSync(join(root, "fake.js"), "console.log(JSON.stringify(process.argv.slice(2)));\n");
  writeFileSync(join(root, "fake-copilot.cmd"), '@node "%~dp0fake.js" %*\r\n');
  const invoke = args => JSON.parse(execFileSync("powershell.exe", [
    "-NoProfile", "-ExecutionPolicy", "Bypass", "-File", `${windowsRoot}\\acp.ps1`, ...args,
  ], { cwd: root, encoding: "utf8" }));
  const { acp, copilot } = JSON.parse(execFileSync("chezmoi", ["data", "--format", "json"], { encoding: "utf8" }));
  const defaults = invoke([]);
  assert.deepEqual(defaults.slice(0, 6), ["copilot", "--hub", "--mode", "interactive", "--model", copilot.defaults.model]);
  assert.ok(!invoke(["--no-hub"]).some(arg => arg === "--hub" || arg === "--no-hub"));
  assert.equal(invoke(["--hub"]).filter(arg => arg === "--hub").length, 1);
  assert.deepEqual(invoke(["--prompt", "--no-hub"]).slice(-2), ["--prompt", "--no-hub"]);
  const approvals = defaults.filter(arg => arg.startsWith("--allow-tool=shell("));
  assert.deepEqual(approvals, [...acp.shellApprovals.windows, ...acp.shellApprovals.common].map(rule => `--allow-tool=shell(${rule})`));
  assert.ok(defaults.includes("--allow-tool=sbx-host(exec)"));
  assert.ok(!defaults.some(arg => arg.startsWith("--allow-tool=host-attachments")));
  for (const flags of [["--autopilot"], ["--mode", "plan"], ["--model", "custom-model"], ["--model=custom-model"]]) {
    const args = invoke(flags);
    assert.deepEqual(args.slice(-flags.length), flags);
    const replaced = flags[0].startsWith("--model") ? copilot.defaults.model : "interactive";
    assert.ok(!args.includes(replaced));
  }
  assert.ok(!invoke(["--prompt", "--autopilot"]).includes("interactive"));
  assert.deepEqual(invoke(["--interactive", "--autopilot"]).slice(0, 4), ["copilot", "--hub", "--mode", "interactive"]);
});
