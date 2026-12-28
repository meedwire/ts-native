/** `ts-native run` do molde `app`: constroi e poe o app na frente da pessoa. */
import { join, resolve } from "node:path";
import { appBuildOf, appId, buildApp } from "./build-app.ts";
import { androidActivity, androidDevice, developAndroidApp, developIosApp, developMacApp, fileName, openAndroidApp, openIosApp, openMacApp, runTool, shootMacApp } from "@meedwire/ts-native-ui-app/hosts";
import { hostDirFor, type BuildOptions, type Platform, type ProjectContext, type RunOptions } from "./project.ts";

/** `--screenshot` sozinho = tamanho padrao; `--screenshot=WxH` = explicito. */
export function parseScreenshotSize(value: true | string): { width: number; height: number } {
  if (value === true) return { width: 1280, height: 832 };
  const match = /^(\d+)x(\d+)$/.exec(value.trim());
  if (!match) throw new Error(`--screenshot espera WxH (ex.: 1280x832), recebido "${value}"`);
  return { width: Number(match[1]), height: Number(match[2]) };
}

// `ts-native dev`: o app aberto recebe cada arquivo salvo (`documentation/reference/HOT_RELOAD.md`).
export async function developApp(ctx: ProjectContext, platform: Platform, options: BuildOptions): Promise<number> {
  if (platform !== "macos" && platform !== "android" && platform !== "ios") throw new Error(`dev: ${platform} ainda nao troca codigo com o app aberto; use --platform macos|android|ios`);
  const build = appBuildOf(ctx, platform, options), app = { ...build, out: `${build.out}-dev`, id: `${build.id}.dev`, name: `${build.name} dev` };
  await (platform === "macos" ? developMacApp : platform === "ios" ? developIosApp : developAndroidApp)(app, ctx.root);
  // Ate a pessoa parar: uma base que nao compila espera o proximo arquivo salvo.
  return new Promise(() => {});
}

export function runApp(ctx: ProjectContext, platform: Platform, options: BuildOptions & RunOptions): void {
  if (platform === "android") androidDevice();
  if (platform === "ios" && options.device) throw new Error("run: o ts-native nao assina o app; construa com `ts-native build --platform ios --device` e assine (documentation/guide/using.md)");
  const { artifact } = buildApp(ctx, platform, options);
  if (options.screenshot) {
    if (platform !== "macos") throw new Error("--screenshot so existe no macOS: e o host dele que desenha sem janela");
    const { width, height } = parseScreenshotSize(options.screenshot), png = resolve(ctx.root, "dist/macos/screenshot.png");
    shootMacApp(artifact, png, width, height);
    console.log(`[ts-native] screenshot sem janela: ${png} (${width}x${height})`);
  }
  if (options.noLaunch) return console.log(`[ts-native] --no-launch: pronto em ${artifact}`);
  if (platform === "macos") openMacApp(artifact);
  else if (platform === "ios") openIosApp(artifact, appId(ctx.manifest));
  else if (platform === "android") openAndroidApp(artifact, appId(ctx.manifest), androidActivity(hostDirFor(ctx, "android").dir));
  else if (process.platform === "win32") runTool(join(artifact, `${fileName(ctx.manifest.name)}.exe`), [], artifact);
  else throw new Error(`o app de Windows esta pronto em ${artifact}: copie a pasta para o PC e abra o .exe`);
}
