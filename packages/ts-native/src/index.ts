#!/usr/bin/env bun
/**
 * ts-native — criar e conduzir projetos ts-native.
 *
 *   ts-native init <nome> [--template lib|app] [--platform macos,android,...] [--dir <pasta>] [--no-install]
 *   ts-native build [--platform ...] [-O0|-O1|-O2]
 *   ts-native run   [--platform macos|windows|android|ios] [--screenshot[=WxH]] [--no-launch]
 *   ts-native dev   [--platform macos|android]
 *   ts-native types
 *   ts-native eject --platform macos|android
 *   ts-native update keys|publish|status|percent|pause|resume|cancel
 *   ts-native cache [clean]
 *
 * `ntsc compile` continua sendo a camada baixa; este bin so orquestra.
 */
import { flagBoolean, flagList, flagString, parseArgs } from "./args.ts";
import {
  assertPlatformsAllowed,
  hostPlatform,
  loadProject,
  parsePlatform,
  PLATFORMS,
  type BuildOptions,
  type Platform,
  type TemplateKind,
} from "./project.ts";
import { developApp, runApp } from "./run.ts";
import { writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { cacheEntries, cacheLimit, cacheRoot, clearCache } from "@meedwire/ts-native-compiler/cache";

const USAGE = `uso:
  ts-native create-rn-module <nome> [--platforms=android,ios,windows,macos] [--dir <pasta>] [--no-install]
  ts-native prepare-rn-module
  ts-native init <nome> [--template lib|app] [--platform ${PLATFORMS.join(",")}] [--dir <pasta>] [--no-install]
  ts-native build [--platform a,b] [-O0|-O1|-O2] [--release] [--device]   (--device: iOS para um iPhone, sem assinatura; sem ele, o simulador)
  ts-native run   [--platform macos|windows|android|ios] [--screenshot[=WxH]] [--no-launch] [--release]
  ts-native dev   [--platform macos|android|ios]   (abre o app e leva a ele cada arquivo salvo, sem perder o estado)
  ts-native types   (os modulos do sistema que o projeto importa e os enderecos das paginas, para o editor)
  ts-native eject --platform macos|android
  ts-native update <o que>   (publica versoes do app pela rede, acompanha, pausa e cancela; "ts-native update" explica)
  ts-native cache [clean]   (o que o compilador guarda nesta maquina; TS_NATIVE_CACHE muda a pasta, TS_NATIVE_CACHE_MAX_MB o teto)

moldes:
  lib  codigo sem UI (servidor, biblioteca, modulo) — macos, linux, windows, android, ios
  app  UI com ts-native-ui — macos, windows, android, ios`;

function optLevel(argv: string[]): BuildOptions["optLevel"] {
  const flag = argv.find((arg) => /^-O[0-2]$/.test(arg));
  return flag ? (flag.slice(1) as BuildOptions["optLevel"]) : "O0";
}

async function writeTypes(root: string): Promise<number> {
  const { typesOfSystem } = await import("@meedwire/ts-native-compiler/types"), types = typesOfSystem([root]);
  const { writeRouteTypes } = await import("@meedwire/ts-native-ui-app/route-types"), routes = writeRouteTypes(root);
  if (routes !== undefined) console.log("[ts-native] routes.d.ts escrito: push, replace e <Link> so aceitam os enderecos das paginas");
  if (types === undefined) { if (routes === undefined) console.log("[ts-native] nenhum modulo do sistema e importado aqui"); return 0; }
  writeFileSync(join(root, "native-modules.d.ts"), types);
  console.log(`[ts-native] native-modules.d.ts escrito (${Math.round(types.length / 1024)} KB)`);
  return 0;
}

// Cada comando traz so o que usa: `dev` abre o app sem esperar o compilador do TypeScript carregar.
async function main(argv: string[]): Promise<number> {
  const command = argv[0];
  const rest = argv.slice(1).filter((arg) => !/^-O[0-2]$/.test(arg));
  const args = parseArgs(rest);

  if (!command || command === "help" || command === "--help" || command === "-h") {
    console.log(USAGE);
    return command ? 0 : 1;
  }

  if (command === "create-rn-module") {
    const [{ createRnModule }, { RN_PLATFORMS }] = await Promise.all([import("./create-rn-module.ts"), import("@meedwire/ts-native-module-kit")]);
    const name = args.positional[0];
    if (!name) throw new Error("create-rn-module: informe o nome do pacote");
    if (args.flags.has("platforms") && !flagString(args, "platforms")) throw new Error("--platforms exige uma lista");
    createRnModule({ name, platforms: flagList(args, "platforms") ?? [...RN_PLATFORMS],
      parentDir: resolve(process.cwd(), flagString(args, "dir") ?? "."), install: !flagBoolean(args, "no-install") });
    return 0;
  }

  if (command === "init") {
    const name = args.positional[0];
    if (!name || !/^[A-Za-z_][A-Za-z0-9_-]*$/.test(name)) {
      console.error(`init: nome invalido "${name ?? ""}" (letras, digitos, _ e -; comecar por letra ou _)`);
      return 1;
    }
    const templateRaw = flagString(args, "template") ?? "lib";
    if (templateRaw !== "lib" && templateRaw !== "app") {
      console.error(`init: --template deve ser lib|app (recebido "${templateRaw}")`);
      return 1;
    }
    const template: TemplateKind = templateRaw;
    const platforms = (flagList(args, "platform") ?? [hostPlatform()]).map(parsePlatform);
    assertPlatformsAllowed(template, platforms);
    const parentDir = resolve(process.cwd(), flagString(args, "dir") ?? ".");
    // `initProject` anuncia a criacao e os proximos passos na ordem certa;
    // imprimir aqui depois do retorno poria "projeto criado" abaixo deles.
    const { initProject } = await import("./init.ts");
    initProject({ name, template, platforms, parentDir, install: !flagBoolean(args, "no-install") });
    return 0;
  }

  if (command === "cache") {
    const megabytes = (bytes: number): string => `${Math.round(bytes / 1e6)} MB`;
    if (args.positional[0] === "clean") {
      const { freed, left } = clearCache();
      console.log(`[ts-native] ${megabytes(freed)} liberados${left > 0 ? `; ${megabytes(left)} em uso agora ficam` : ""}`);
      return 0;
    }
    if (args.positional[0] !== undefined) throw new Error("cache: use \"ts-native cache\" ou \"ts-native cache clean\"");
    const entries = cacheEntries();
    console.log(`${cacheRoot()}: ${megabytes(entries.reduce((sum, one) => sum + one.bytes, 0))} de ${megabytes(cacheLimit())}, ${entries.length} itens`);
    return 0;
  }

  if (command === "update") {
    const { update } = await import("./update.ts");
    return update(args);
  }

  const ctx = loadProject();
  if (command === "prepare-rn-module") {
    if (ctx.manifest.template !== "rn-module") throw new Error("prepare-rn-module exige projeto rn-module");
    const { generateRnModule } = await import("@meedwire/ts-native-module-kit");
    generateRnModule({ root: ctx.root, ...ctx.manifest });
    console.log("[ts-native] API e integracoes RN atualizadas");
    return 0;
  }
  if (command === "types") {
    return writeTypes(ctx.root);
  }
  const options: BuildOptions = { optLevel: optLevel(argv), release: flagBoolean(args, "release"), device: flagBoolean(args, "device") };

  if (command === "build") {
    const platforms = (flagList(args, "platforms") ?? flagList(args, "platform") ?? ctx.manifest.platforms).map(parsePlatform);
    const { buildProject } = await import("./build.ts");
    buildProject(ctx, platforms, options);
    return 0;
  }

  if (command === "run") {
    if (ctx.manifest.template === "rn-module") throw new Error("rn-module roda dentro do aplicativo React Native consumidor; use build e reconstrua o app");
    const platform: Platform = parsePlatform(flagString(args, "platform") ?? hostPlatform());
    if (ctx.manifest.template === "lib") {
      if (platform !== hostPlatform()) {
        console.error(`run: molde lib so executa no host (${hostPlatform()}); para ${platform} use "ts-native build --platform ${platform}"`);
        return 1;
      }
      const { runLib } = await import("./build-lib.ts");
      runLib(ctx, options);
      return 0;
    }
    assertPlatformsAllowed("app", [platform]);
    const screenshotRaw = args.flags.get("screenshot");
    runApp(ctx, platform, {
      ...options,
      ...(screenshotRaw === true ? { screenshot: true } : typeof screenshotRaw === "string" ? { screenshot: screenshotRaw } : {}),
      noLaunch: flagBoolean(args, "no-launch"),
    });
    return 0;
  }

  if (command === "dev") {
    if (ctx.manifest.template !== "app") throw new Error("dev: so o molde app tem uma tela para trocar enquanto roda");
    return developApp(ctx, parsePlatform(flagString(args, "platform") ?? hostPlatform()), options);
  }

  if (command === "eject") {
    if (ctx.manifest.template !== "app") {
      console.error("eject: so o molde app tem host para ejetar");
      return 1;
    }
    const raw = flagString(args, "platform");
    if (!raw) {
      console.error("eject: informe --platform macos|android");
      return 1;
    }
    const platform = parsePlatform(raw);
    assertPlatformsAllowed("app", [platform]);
    const { ejectHost } = await import("./eject.ts");
    const dir = ejectHost(ctx, platform);
    console.log(`[ts-native] host ${platform} ejetado em ${dir}`);
    return 0;
  }

  console.error(`comando desconhecido: ${command}\n${USAGE}`);
  return 1;
}

try {
  process.exit(await main(process.argv.slice(2)));
} catch (error) {
  console.error(`[ts-native] ${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
}
