/** `ts-native build` do molde `app`: do `.tsx` ao que o sistema abre. O trabalho de cada sistema esta em `hosts.ts`. */
import { existsSync } from "node:fs";
import { relative, resolve } from "node:path";
import { buildAndroidApp, buildIosApp, buildMacApp, buildWindowsApp, fileName, type AppBuild } from "@meedwire/ts-native-ui-app/hosts";
import { makeAndroidLauncher, putLauncher, unpackVersion } from "./update-build.ts";
import { hostDirFor, iconFor, type BuildOptions, type BuildOutput, type Platform, type ProjectContext, type ProjectManifest } from "./project.ts";

export function resolveAppEntry(ctx: ProjectContext): string {
  const entry = resolve(ctx.root, ctx.manifest.entry);
  if (!existsSync(entry)) throw new Error(`entry "${ctx.manifest.entry}" nao existe em ${ctx.root} (ajuste "entry" no ts-native.json)`);
  return entry;
}

/** Como um sistema conhece o app (`applicationId`, bundle id): o `id` do manifesto, ou o nome feito pacote Java. */
export function appId({ name, id }: ProjectManifest): string {
  if (id !== undefined) return id;
  const part = name.toLowerCase().replace(/[^a-z0-9_]/g, "_");
  return `dev.tsnative.${/^[a-z_]/.test(part) ? part : `app_${part}`}`;
}

/** O que `hosts.ts` precisa saber do projeto. A saida vai para `<projeto>/dist/<plataforma>`. */
export function appBuildOf(ctx: ProjectContext, platform: Platform, options: BuildOptions): AppBuild {
  const host = hostDirFor(ctx, platform), { name, title, version, scheme, macos, android } = ctx.manifest, icon = iconFor(ctx.manifest, platform);
  if (icon !== undefined && !existsSync(resolve(ctx.root, icon))) throw new Error(`icone "${icon}" nao existe em ${ctx.root} (ajuste "icon" no ts-native.json)`);
  return {
    entry: resolveAppEntry(ctx), out: resolve(ctx.root, "dist", platform), name: title ?? name, id: appId(ctx.manifest), opt: options.optLevel,
    ...(host.ejected ? { host: host.dir } : {}), ...(macos ? { mac: macos } : {}), ...(android ? { android } : {}),
    ...(version ? { version } : {}), ...(scheme ? { scheme } : {}), ...(icon ? { icon: resolve(ctx.root, icon) } : {}),
  };
}

export function buildApp(ctx: ProjectContext, platform: Platform, options: BuildOptions): BuildOutput {
  const app = appBuildOf(ctx, platform, options);
  const notes = [app.host ? `host do projeto: ${relative(ctx.root, app.host)}/` : `host do ts-native${platform === "windows" || platform === "ios" ? "" : ` ("ts-native eject --platform ${platform}" traz uma copia para o projeto)`}`];
  if (platform === "macos") return { platform, artifact: buildMacApp(app), kind: "app-bundle", notes };
  if (platform === "android") {
    const launcher = ctx.manifest.updates === undefined ? undefined : makeAndroidLauncher({ id: app.id, number: app.version ?? "1.0.0", work: app.out });
    const artifact = buildAndroidApp({ ...app, release: options.release, ...(launcher === undefined ? {} : { launcher: launcher.assembly }) });
    if (launcher !== undefined) {
      unpackVersion(artifact, resolve(app.out, fileName(app.name)), launcher.shipped);
      notes.push(`atualizacao: versao ${launcher.shipped.version.release}; "ts-native update publish --platform=android" mostra o que iria para o servidor`);
      if (ctx.manifest.updates?.url.startsWith("http:")) notes.push('atualizacao: o Android so aceita "https://"; com "http://" o app precisa de android:usesCleartextTraffic no AndroidManifest.xml dele');
    }
    return { platform, artifact, kind: "apk", notes };
  }
  if (platform === "windows") {
    const artifact = buildWindowsApp(app);
    if (ctx.manifest.updates) {
      const { release } = putLauncher(artifact, { name: fileName(app.name), id: app.id, number: app.version ?? "1.0.0", about: resolve(app.out, "about.s"), work: app.out });
      notes.push(`atualizacao: versao ${release}; \"ts-native update publish\" mostra o que iria para o servidor`);
    }
    return { platform, artifact, kind: "app-folder", notes };
  }
  if (platform === "ios") {
    if (options.device) notes.push("sem assinatura: o iPhone so abre depois de assinado (documentation/guide/using.md)");
    return { platform, artifact: buildIosApp({ ...app, device: options.device }), kind: "app-bundle", notes };
  }
  throw new Error(`molde app nao tem host para ${platform}`);
}
