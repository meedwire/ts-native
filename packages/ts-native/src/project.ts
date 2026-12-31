/**
 * Contrato do projeto ts-native: o manifesto `ts-native.json`, os nomes de
 * plataforma que a pessoa digita e o que cada comando recebe.
 *
 * Decisoes fixas (nao mudar sem atualizar init/build/run/eject juntos):
 * - o projeto gerado NAO carrega scripts de toolchain; `ts-native build|run`
 *   moram no compilador e leem o manifesto;
 * - os hosts de UI moram nos pacotes do motor e sao usados de la; `ts-native
 *   eject` copia um para dentro do projeto quando a pessoa precisa customizar
 *   (janela, tema...). `hostDirFor` decide qual usar;
 * - nomes de plataforma sao os do usuario (`macos`), e so viram os do
 *   compilador (`darwin`) na fronteira com o `cli.ts`.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { androidHost, isAndroidPermission, likelyPermission, macHost, type AndroidPermission, type AndroidSettings, type MacSettings } from "@meedwire/ts-native-ui-app/hosts";
import { isAppScheme } from "@meedwire/ts-native-ui-app/app-links";

export const PLATFORMS = ["macos", "linux", "windows", "android", "ios"] as const;
export type Platform = (typeof PLATFORMS)[number];

export type CompilerPlatform = "darwin" | "linux" | "windows" | "android" | "ios";

export type TemplateKind = "lib" | "app" | "rn-module";

export const MANIFEST_FILE = "ts-native.json";

export interface ProjectManifest {
  name: string;
  template: TemplateKind;
  /** Entry relativa a raiz do projeto (`src/main.ts` | `ui.tsx`). */
  entry: string;
  platforms: Platform[];
  /**
   * Somente `lib`: o que `build` produz onde o alvo permite escolher.
   * Android e iOS sao sempre `shared`; Windows sai `.exe` ou `.dll` por aqui.
   */
  artifact?: "executable" | "shared";
  /** Somente `app`: o nome que a pessoa le sob o icone. Sem ele, `name`. */
  title?: string;
  /** Somente `app`: como os sistemas conhecem o app (`com.empresa.app`). Sem ele, sai de `name`. */
  id?: string;
  /** Somente `app`: "1.2.3". Sem ela, "1.0.0". */
  version?: string;
  /** Somente `app`: um PNG quadrado (1024 px), do qual sai o icone de cada sistema; ou um por sistema. */
  icon?: string | IconBySystem;
  /** Somente `app`: os enderecos `<scheme>://...` abrem o app; quem os ouve e `native-app/links`. */
  scheme?: string;
  /** Somente `app`: barra de menus e assinatura no macOS. */
  macos?: MacSettings;
  /** Somente `app`: o que o app pede ao Android. */
  android?: AndroidSettings;
  /** Somente `app`: o app se atualiza pela rede (`ts-native update`); no Windows, sai com o lancador que troca a versao e volta sozinho. */
  updates?: UpdateSettings;
}

/** Um PNG por sistema; `default` e o de quem nao esta escrito. */
export type IconBySystem = Partial<Record<"default" | Platform, string>>;

export interface UpdateSettings {
  /** Onde o servidor das versoes esta montado, como "https://exemplo.com/updates". */
  url: string;
  /** Quem recebe: "production", "test". */
  channel: string;
}

/** Os campos do manifesto. Um nome fora daqui e recusado: ignorado, um campo mal escrito pareceria valer. */
const FIELDS: Record<keyof ProjectManifest, true> = {
  name: true, template: true, entry: true, platforms: true, artifact: true, title: true, id: true, version: true, icon: true, scheme: true, macos: true, android: true,
  updates: true,
};

const ICON_KEYS = ["default", "windows", "macos", "android", "ios"] as const;

export interface ProjectContext {
  /** Raiz do projeto (pasta do `ts-native.json`). */
  root: string;
  manifest: ProjectManifest;
  /** Raiz do checkout do compilador que esta executando o comando. */
}

export interface BuildOptions {
  /** Android: o app final, que nao se abre por depuracao. */
  release?: boolean;
  /** iOS: para um iPhone, sem assinatura, em vez do simulador. */
  device?: boolean;
  optLevel: "O0" | "O1" | "O2";
}

export interface BuildOutput {
  platform: Platform;
  /** Caminho absoluto do artefato principal. */
  artifact: string;
  kind: "executable" | "shared" | "assembly" | "apk" | "app-bundle" | "app-folder";
  /** O que a pessoa precisa saber (ex.: "linux: so assembly a partir do macOS; linke com ..."). */
  notes: string[];
}

export interface RunOptions {
  /** `true` = tamanho padrao; `"WxH"` = tamanho explicito. */
  screenshot?: true | string;
  noLaunch?: boolean;
}

export function toCompilerPlatform(platform: Platform): CompilerPlatform {
  return platform === "macos" ? "darwin" : platform;
}

export function hostPlatform(): Platform {
  if (process.platform === "darwin") return "macos";
  if (process.platform === "win32") return "windows";
  return "linux";
}

export function parsePlatform(raw: string): Platform {
  const value = raw.trim().toLowerCase();
  if (value === "darwin" || value === "osx") return "macos";
  if ((PLATFORMS as readonly string[]).includes(value)) return value as Platform;
  throw new Error(`plataforma desconhecida: "${raw}" (aceitas: ${PLATFORMS.join(", ")})`);
}

export function findProjectRoot(start: string): string | null {
  let current = resolve(start);
  for (;;) {
    if (existsSync(resolve(current, MANIFEST_FILE))) return current;
    const parent = dirname(current);
    if (parent === current) return null;
    current = parent;
  }
}

export function readManifest(root: string): ProjectManifest {
  const path = resolve(root, MANIFEST_FILE);
  const parsed = JSON.parse(readFileSync(path, "utf8")) as Partial<ProjectManifest>;
  if (typeof parsed.name !== "string" || !parsed.name) throw new Error(`${path}: "name" ausente`);
  if (parsed.template !== "lib" && parsed.template !== "app" && parsed.template !== "rn-module") throw new Error(`${path}: "template" deve ser lib|app|rn-module`);
  if (typeof parsed.entry !== "string" || !parsed.entry) throw new Error(`${path}: "entry" ausente`);
  if (!Array.isArray(parsed.platforms) || parsed.platforms.length === 0) throw new Error(`${path}: "platforms" vazio`);
  const platforms = parsed.platforms.map((item) => parsePlatform(String(item)));
  refuseUnknown(path, "", parsed, Object.keys(FIELDS));
  if (parsed.android !== undefined && parsed.template !== "app") throw new Error(`${path}: "android" so vale para o molde "app"`);
  return {
    name: parsed.name,
    template: parsed.template,
    entry: parsed.entry,
    platforms,
    ...(parsed.artifact ? { artifact: parsed.artifact } : {}),
    ...appAbout(path, parsed),
    ...(parsed.macos ? { macos: macSettings(path, parsed.macos) } : {}),
    ...(parsed.android !== undefined ? { android: androidSettings(path, parsed.android) } : {}),
    ...(parsed.updates !== undefined ? { updates: updateSettings(path, parsed.updates) } : {}),
  };
}

function appAbout(path: string, { title, id, version, icon, scheme }: Partial<ProjectManifest>): Pick<ProjectManifest, "title" | "id" | "version" | "icon" | "scheme"> {
  for (const [key, value] of Object.entries({ title, id, version, scheme })) if (value !== undefined && (typeof value !== "string" || !value)) throw new Error(`${path}: "${key}" deve ser um texto`);
  // O que os dois lados aceitam: Android nao aceita hifen, e o macOS nao aceita sublinhado; um segmento so nao e um id.
  if (id !== undefined && !/^[a-zA-Z][a-zA-Z0-9]*(\.[a-zA-Z][a-zA-Z0-9_]*)+$/.test(id)) throw new Error(`${path}: "id" deve ser como "com.empresa.app" (letras, numeros e pontos)`);
  if (version !== undefined && !/^\d+(\.\d{1,3}){0,2}([-+].+)?$/.test(version)) throw new Error(`${path}: "version" deve ser como "1.2.3"`);
  if (scheme !== undefined && !isAppScheme(scheme)) throw new Error(`${path}: "scheme" deve ser um nome do app em minusculas, como "meuapp"`);
  return { ...(title ? { title } : {}), ...(id ? { id } : {}), ...(version ? { version } : {}), ...(icon !== undefined ? { icon: iconSettings(path, icon) } : {}), ...(scheme ? { scheme } : {}) };
}

function iconSettings(path: string, given: unknown): string | IconBySystem {
  if (typeof given === "string" && given) return given;
  if (typeof given !== "object" || given === null || Array.isArray(given)) throw new Error(`${path}: "icon" deve ser um texto, ou um por sistema, como { "default": "icon.png", "windows": "icon-windows.png" }`);
  refuseUnknown(path, "icon.", given, ICON_KEYS);
  const icons: IconBySystem = {};
  for (const [key, value] of Object.entries(given)) {
    if (typeof value !== "string" || !value) throw new Error(`${path}: "icon.${key}" deve ser um texto`);
    for (const known of ICON_KEYS) if (known === key) icons[known] = value;
  }
  if (Object.keys(icons).length === 0) throw new Error(`${path}: "icon" esta vazio (aceitos: ${ICON_KEYS.map((key) => `"${key}"`).join(", ")})`);
  return icons;
}

/** O PNG do app num sistema: o dele, ou o `default`. Sem `icon` no manifesto, o icone do sistema para quem nao tem um. */
export function iconFor({ icon }: Pick<ProjectManifest, "icon">, platform: Platform): string | undefined {
  if (icon === undefined || typeof icon === "string") return icon;
  const own = icon[platform] ?? icon.default;
  if (own === undefined) throw new Error(`o "icon" do ${MANIFEST_FILE} nao tem imagem para ${platform}: acrescente "${platform}", ou "default" para todos os que faltam`);
  return own;
}

function macSettings(path: string, given: MacSettings): MacSettings {
  const { menuBar, sign } = given;
  if (menuBar && (typeof menuBar.symbol !== "string" || !(menuBar.width > 0) || !(menuBar.height > 0))) throw new Error(`${path}: "macos.menuBar" pede symbol, width e height`);
  if (sign !== undefined && (typeof sign !== "string" || !sign)) throw new Error(`${path}: "macos.sign" deve ser o nome de uma identidade de assinatura`);
  return { ...(menuBar ? { menuBar } : {}), ...(sign ? { sign } : {}) };
}

function refuseUnknown(path: string, prefix: string, given: object, fields: readonly string[]): void {
  const wrong = Object.keys(given).find((key) => !fields.includes(key));
  if (wrong !== undefined) throw new Error(`${path}: campo desconhecido "${prefix}${wrong}" (aceitos: ${fields.map((field) => `"${field}"`).join(", ")})`);
}

function updateSettings(path: string, given: Partial<UpdateSettings>): UpdateSettings {
  refuseUnknown(path, "updates.", given, ["url", "channel"]);
  const { url, channel } = given;
  if (typeof url !== "string" || !URL.canParse(url)) throw new Error(`${path}: "updates.url" deve ser o endereco do servidor das versoes`);
  if (typeof channel !== "string" || !/^[a-z0-9-]+$/.test(channel)) throw new Error(`${path}: "updates.channel" deve ser um nome em minusculas, como "production"`);
  return { url: url.replace(/\/+$/, ""), channel };
}

function androidSettings(path: string, given: unknown): AndroidSettings {
  if (typeof given !== "object" || given === null || Array.isArray(given)) throw new Error(`${path}: "android" deve ser um objeto, como { "permissions": ["android.permission.CAMERA"] }`);
  refuseUnknown(path, "android.", given, ["permissions"]);
  const asked: unknown = "permissions" in given ? given.permissions : [];
  if (!Array.isArray(asked)) throw new Error(`${path}: "android.permissions" deve ser uma lista, como ["android.permission.CAMERA"]`);
  return { permissions: asked.map((name: unknown) => androidPermission(path, name)) };
}

function androidPermission(path: string, name: unknown): AndroidPermission {
  if (typeof name === "string" && isAndroidPermission(name)) return name;
  const likely = typeof name === "string" ? likelyPermission(name) : undefined;
  throw new Error(`${path}: "android.permissions" tem ${JSON.stringify(name)}, que nao e uma permissao do Android${likely ? `; seria "${likely}"?` : " (nomes: https://developer.android.com/reference/android/Manifest.permission)"}`);
}

export function writeManifest(root: string, manifest: ProjectManifest): void {
  writeFileSync(resolve(root, MANIFEST_FILE), JSON.stringify(manifest, null, 2) + "\n", "utf8");
}

export function loadProject(cwd: string = process.cwd()): ProjectContext {
  const root = findProjectRoot(cwd);
  if (!root) {
    throw new Error(`nenhum ${MANIFEST_FILE} encontrado a partir de ${cwd}; rode dentro de um projeto criado por "ts-native init"`);
  }
  return { root, manifest: readManifest(root) };
}

/** Plataformas com host de UI hoje. */
export const APP_PLATFORMS: readonly Platform[] = ["macos", "windows", "android", "ios"];
export const LIB_PLATFORMS: readonly Platform[] = ["macos", "linux", "windows", "android", "ios"];

export function allowedPlatformsFor(template: TemplateKind): readonly Platform[] {
  return template === "app" ? APP_PLATFORMS : template === "rn-module" ? ["android", "ios", "windows", "macos"] : LIB_PLATFORMS;
}

export function assertPlatformsAllowed(template: TemplateKind, platforms: readonly Platform[]): void {
  const allowed = allowedPlatformsFor(template);
  const rejected = platforms.filter((platform) => !allowed.includes(platform));
  if (rejected.length === 0) return;
  const detail =
    template === "app"
      ? `o molde "app" so tem host de UI para ${allowed.join(", ")}. Para codigo sem UI nessas plataformas use --template lib.`
      : `o molde "lib" aceita ${allowed.join(", ")}.`;
  throw new Error(`plataforma(s) nao suportada(s) para --template ${template}: ${rejected.join(", ")}. ${detail}`);
}

/**
 * Onde esta o host de UI de uma plataforma para este projeto.
 * Ejetado (`<projeto>/<plataforma>/`) vence; senao o canonico do compilador.
 */
export interface HostDir {
  dir: string;
  ejected: boolean;
}

/** Pasta do host que vem com o ts-native. Windows e iOS nao tem: a janela deles e codigo do proprio programa. */
export function canonicalHostDir(platform: Platform): string {
  if (platform === "macos") return macHost();
  return platform === "android" ? androidHost() : "";
}

export function hostDirFor(ctx: ProjectContext, platform: Platform): HostDir {
  const dir = resolve(ctx.root, platform);
  if (existsSync(resolve(dir, platform === "macos" ? "main.swift" : "settings.gradle.kts"))) return { dir, ejected: true };
  return { dir: canonicalHostDir(platform), ejected: false };
}
