import { expect, test } from "bun:test";
import { spawn } from "node:child_process";
import { commandLinePattern, matchingPids } from "./guarded-run.ts";
import { findSelfSpawnReference } from "./out-of-scope.ts";

test("pega o auto-spawn pelo caminho do interpretador", () => {
  expect(findSelfSpawnReference("const c = execFile(process.argv[0], ['--x']);")?.line).toBe(1);
  expect(findSelfSpawnReference("a();\nspawn(process.execPath, ['-e', '1']);")?.line).toBe(2);
  expect(findSelfSpawnReference("const { execPath } = process;")).toBeDefined();
  expect(findSelfSpawnReference("spawn(process.argv0, []);")).toBeDefined();
  expect(findSelfSpawnReference("fork(x, [], { execArgv: [] });")).toBeDefined();
  expect(findSelfSpawnReference("const [node] = process.argv;")).toBeDefined();
  expect(findSelfSpawnReference("spawn(process . execPath);")).toBeDefined();
  expect(findSelfSpawnReference('spawn("http://x", process.execPath);')).toBeDefined();
});

test("não pega teste sem o caminho do interpretador", () => {
  expect(findSelfSpawnReference("fork(__filename);")).toBeUndefined();
  expect(findSelfSpawnReference("const arg = process.argv[2]; process.argv.slice(2);")).toBeUndefined();
  expect(findSelfSpawnReference("const server = http.createServer();")).toBeUndefined();
});

test("comentário que cita process.execPath não conta", () => {
  expect(findSelfSpawnReference("// spawn(process.execPath)\nconst a = 1;")).toBeUndefined();
  expect(findSelfSpawnReference("/* process.argv[0]\n   process.execPath */ const a = 1;")).toBeUndefined();
  expect(findSelfSpawnReference("const a = 1; // process.argv0")).toBeUndefined();
});

test("a contagem por linha de comando acha os processos do binário", async () => {
  const children = [1, 2, 3].map(() => spawn("sleep", ["4321.5"]));
  try {
    await Bun.sleep(300);
    expect(matchingPids(`sleep 4321\\.5$`).length).toBe(3);
    expect(commandLinePattern("/a/b.c")).toBe("^/a/b\\.c( |$)");
  } finally {
    for (const child of children) child.kill("SIGKILL");
  }
});
