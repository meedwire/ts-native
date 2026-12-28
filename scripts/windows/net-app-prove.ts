#!/usr/bin/env bun
/**
 * Prova dos sockets num app com janela: monta `fixtures/labs/net-app`, serve a outra ponta nesta maquina e mostra o que o app contou.
 *
 *   NTSC_WINDOWS_SSH=win NTSC_WINDOWS_DIR='C:\rnw088\ntsc-net' bun run scripts/windows/net-app-prove.ts
 *   bun run scripts/windows/net-app-prove.ts --mac
 *
 * No PC o app abre na sessao de quem esta logado (tarefa agendada `ntsc-net-app`, apagada no fim) e chega aqui pelo proprio ssh, sem abrir
 * porta na rede. Sem NTSC_WINDOWS_SSH so compila e liga. Escreve apenas em NTSC_WINDOWS_DIR no PC.
 */
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { createServer, type Socket } from "node:net";
import { join, resolve } from "node:path";
import { buildMacApp, buildWindowsApp } from "../../packages/ts-native-ui-app/src/hosts.ts";

const root = resolve(import.meta.dir, "../.."), mac = process.argv.includes("--mac");
const app = { entry: join(root, "fixtures/labs/net-app/ui.tsx"), out: join(root, "out/net-app", mac ? "macos" : "windows"), name: "netapp", id: "dev.nativets.netapp", opt: "O2" as const };
const built = mac ? buildMacApp(app) : buildWindowsApp(app);
console.log(`built ${built}`);
const host = process.env.NTSC_WINDOWS_SSH, directory = process.env.NTSC_WINDOWS_DIR;
if (!mac && (!host || !directory)) {
  console.log("NTSC_WINDOWS_SSH/NTSC_WINDOWS_DIR ausentes: execucao no Windows PULADA");
  process.exit(0);
}

const TALK = 47011, PRINT = 47012, REPORT = 47013, ANSWERS = 20;
const delays: number[] = [];
let printed = 0, awake = -1;
// 20 respostas, cada uma 300 ms depois da pergunta; 6 s de silencio; uma chamada; o fim.
function talk(socket: Socket): void {
  let answered = 0, called = 0;
  socket.on("error", (error) => console.log(String(error)));
  socket.on("data", (data) => {
    const text = data.toString(), at = performance.now();
    if (text === "awake") { awake = at - called; setTimeout(() => socket.end(), 1000); return; }
    if (answered > 0) delays.push(Number(text.split(" ")[1]));
    setTimeout(() => {
      socket.write(`${text} ${Math.round(performance.now() - at)}`);
      if (++answered === ANSWERS) setTimeout(() => { called = performance.now(); socket.write("wake"); }, 6000);
    }, 300);
  });
}
const report = new Promise<string>((done) => {
  createServer((socket) => { let text = ""; socket.on("data", (data) => { text += data; }); socket.on("close", () => done(text)); }).listen(REPORT, "127.0.0.1");
});
createServer(talk).listen(TALK, "127.0.0.1");
createServer((socket) => { socket.on("data", (data) => { printed += data.length; }); socket.on("error", () => {}); }).listen(PRINT, "127.0.0.1");

const remote = (...command: string[]): void => {
  const run = spawnSync("ssh", ["-o", "BatchMode=yes", host ?? "", command.join(" && ")], { encoding: "utf8", timeout: 120_000 });
  if (run.status !== 0) console.log(`${command.join(" && ")}: ${run.stdout}${run.stderr}`);
};
let running: ChildProcess;
if (mac) running = spawn(join(built, "Contents/MacOS/app"), { stdio: "ignore" });
else {
  running = spawn("ssh", ["-o", "BatchMode=yes", "-o", "ExitOnForwardFailure=yes", "-N", ...[TALK, PRINT, REPORT].flatMap((port) => ["-R", `${port}:127.0.0.1:${port}`]), host ?? ""], { stdio: "inherit" });
  remote(`if not exist ${directory} mkdir ${directory}`);
  const copy = spawnSync("scp", ["-qr", built, `${host}:${(directory ?? "").replaceAll("\\", "/")}/`], { encoding: "utf8", env: { ...process.env, COPYFILE_DISABLE: "1" } });
  if (copy.status !== 0) { console.error(copy.stderr); running.kill(); process.exit(1); }
  remote(`schtasks /create /f /it /sc once /st 00:00 /tn ntsc-net-app /tr "${directory}\\netapp\\netapp.exe"`, "schtasks /run /tn ntsc-net-app");
}
const told = await Promise.race([report, new Promise<string>((late) => setTimeout(() => late("(nada em 60 s)"), 60_000))]);
if (!mac) remote("schtasks /end /tn ntsc-net-app", "schtasks /delete /f /tn ntsc-net-app");
running.kill();
delays.sort((a, b) => a - b);
const right = printed === 3_000_000 && awake >= 0 && ["connect;", "end;", "close;", "print close;"].every((part) => told.includes(part));
console.log(`${right ? "ok" : "FALHOU"}: o app contou ${told}\natraso do evento, em ms: ${delays.join(" ")}; depois de 6 s parado: ${awake.toFixed(1)}; impressos ${printed} bytes`);
process.exit(right ? 0 : 1);
