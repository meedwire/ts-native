#!/usr/bin/env bun
/**
 * The map of what is supported and what is not yet, in `documentation/guide/support.md`. Nothing in it is written by hand: JavaScript is compiled, run and
 * compared with Bun; CSS and HTML are drawn and compared with Chrome; the names of modules, elements and attributes come from the types.
 *
 *   bun run support-map                  writes the page (about two minutes)
 *   bun run support-map --check          fails if the page says something else than what happens now
 *   bun run support-map --check --quick  only what neither compiles a program nor opens Chrome
 *   bun run support-map --names          asks the Node and the Chrome of this machine for their names again, first
 */
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { scratchFolder } from "../packages/ts-native-compiler/src/pipeline/cache-root.ts";
import { unsupportedCss } from "../packages/ts-native-ui-app/src/engine-in-bun.ts";
import { CSS } from "./support-map/css.ts";
import type { Drawn } from "./support-map/drawn.ts";
import { htmlSupport } from "./support-map/html.ts";
import { LANGUAGE, LIBRARY, type Group, type Piece } from "./support-map/javascript.ts";
import { askNode, moduleSupport, nativeNames, nodeNames, refusedNames } from "./support-map/modules.ts";
import type { Seen } from "./support-map/pictures.ts";
import { askAll, isGeneric, type Answer } from "./support-map/programs.ts";

const ROOT = join(import.meta.dir, ".."), PAGE = join(ROOT, "documentation/guide/support.md"), has = (name: string): boolean => process.argv.includes(`--${name}`), quick = has("quick");
const cell = (text: string): string => text.replaceAll("|", "\\|").replace(/\s+/g, " ").trim();
const code = (text: string): string => `\`${text.replaceAll("`", "")}\``, codes = (all: readonly string[]): string => all.map(code).join(", ");
const written = (name: string): string => /[` ]/.test(name) ? cell(name) : code(cell(name));

/** What the compiler says. It has to be made for a person to read: what is refused, and what to use instead. */
function said(why: string): string {
  if (isGeneric(why)) throw new Error(`the compiler refuses without a message of its own: ${why}`);
  return why;
}
function pieces(groups: readonly Group[], answers: Map<Piece, Answer>): string[] {
  return groups.flatMap((group) => {
    const yes = group.pieces.filter((one) => answers.get(one)!.state === "yes"), not = group.pieces.filter((one) => answers.get(one)!.state !== "yes");
    return [`### ${group.title}`, "", ...(yes.length > 0 ? [`**Funciona:** ${yes.map((one) => written(one.name)).join(", ")}.`, ""] : []),
      ...(not.length > 0 ? ["| Ainda não | O que acontece |", "|---|---|", ...[...Map.groupBy(not, (one) => { const { state, why } = answers.get(one)!; return cell(state === "refused" ? said(why) : `compila e responde outra coisa (${why})`); })].map(([why, all]) => `| ${all.map((one) => written(one.name)).join(", ")} | ${why} |`), ""] : [])];
  });
}
/** If the sheet of an app with this would stop the build. A drawing writes `&` for its box. */
const refusedInBuild = (css: string): boolean => unsupportedCss(css.includes("&") ? css.replaceAll("&", ".box") : `.box { ${css} }`).length > 0;
function drawings(seen: readonly Seen[]): string[] {
  let at = 0;
  return CSS.flatMap((group) => {
    const all = group.drawings.map((one) => ({ name: one.name, refused: refusedInBuild(one.css), seen: seen[at++]! })), yes = all.filter((one) => one.seen.state === "yes"), not = all.filter((one) => one.seen.state !== "yes");
    return [`### ${group.title}`, "", ...(yes.length > 0 ? [`**Igual ao Chrome:** ${yes.map((one) => code(one.name)).join(", ")}.`, ""] : []),
      ...(not.some((one) => one.refused) ? [`**Ainda não, e o build recusa:** ${not.filter((one) => one.refused).map((one) => code(one.name)).join(", ")}.`, ""] : []),
      ...(not.some((one) => !one.refused) ? [`**Ainda não, e passa sem aviso:** ${not.filter((one) => !one.refused).map((one) => `${code(one.name)}${one.seen.state === "different" ? " (sai diferente)" : ""}`).join(", ")}.`, ""] : [])];
  });
}
const propertiesOf = (css: string): string[] => [...css.matchAll(/(?:^|[{;])\s*([a-z-]+)\s*:/g)].map((found) => found[1]!);
/** What a drawing is about, to say of a property that it was seen. */
const seenProperties = (seen: readonly Seen[], well = true): Set<string> => new Set(CSS.flatMap((one) => one.drawings).flatMap((one, i) => (seen[i]!.state === "yes") === well ? propertiesOf(one.css) : []));

function drawn(mode: "names" | "read" | "pictures", tags: readonly string[]): Drawn {
  const ran = Bun.spawnSync(["bun", "--preload", "./scripts/dev/bun-engine-preload.ts", "scripts/support-map/drawn.ts", mode, ...tags], { cwd: ROOT, stdout: "pipe", stderr: "pipe" });
  const line = ran.stdout.toString().split("\n").find((one) => one.startsWith("DRAWN "));
  if (line === undefined) throw new Error(ran.stderr.toString());
  return JSON.parse(line.slice(6)) as Drawn;
}

interface Section { name: string; lines: string[] | null }
function modules(): string[] {
  const refused = refusedNames(scratchFolder("support-modules"));
  if (refused.length > 0) throw new Error(`the types give what the compiler refuses:\n${refused.join("\n")}`);
  const all = moduleSupport(), here = all.filter((one) => one.native !== null), node = new Set(here.map((one) => one.native)), own = [...nativeNames()].filter(([name, given]) => !node.has(name) && given.length > 0);
  const rows = here.map((one) => {
    const lacks = one.lacks.length === 0 ? "nada" : one.lacks.length > 40 ? `${codes(one.lacks.slice(0, 40))} e mais ${one.lacks.length - 40}` : codes(one.lacks);
    return `| ${code(`native:${one.native}`)}${one.native === one.name ? "" : ` (no Node, ${code(one.name)})`} | ${one.has.length} de ${one.has.length + one.lacks.length} | ${one.has.length === 0 ? "outra API: ver o guia" : codes(one.has)} | ${lacks} |`;
  });
  return [`Um módulo do Node se importa com ${code("native:")} no lugar de ${code("node:")}. Os nomes são os do Node ${nodeNames().version}; os que o ts-native tem passam todos pelo compilador. Ter o nome não quer dizer ter todas as opções dele: o quanto os testes do próprio Node passam está em [NODE_COMPAT](../reference/NODE_COMPAT.md).`, "",
    "| Módulo | Nomes | Tem | Ainda não |", "|---|---|---|---|", ...rows, "",
    `**Módulos do Node que ainda não existem:** ${codes(all.filter((one) => one.native === null).map((one) => one.name))}.`, "",
    `**Módulos só do ts-native:** ${codes(own.map(([name]) => `native:${name}`).sort())}, e as pontes ${code("apple:")} e ${code("android:")} para as classes do sistema.`];
}
const SYSTEMS = [["macos", "macOS"], ["windows", "Windows"], ["android", "Android"], ["ios", "iOS"]] as const;
/** The systems a file works on: those that have their own file of everything it imports that differs by system. The plain one is of all the others when it
 *  does not throw. */
function systemsOf(file: string, seen = new Set<string>()): string[] {
  if (seen.has(file)) return SYSTEMS.map(([suffix]) => suffix);
  seen.add(file);
  const own = SYSTEMS.map(([suffix]) => suffix).filter((suffix) => {
    const at = (end: string): boolean => existsSync(file.replace(/\.ts$/, `.${end}.ts`));
    if (SYSTEMS.some(([other]) => file.endsWith(`.${other}.ts`))) return file.endsWith(`.${suffix}.ts`);
    return !SYSTEMS.some(([other]) => at(other)) || !readFileSync(file, "utf8").includes("throw ") || at(suffix) || (at("apple") && (suffix === "macos" || suffix === "ios"));
  });
  const parts = new Bun.Transpiler({ loader: "ts" }).scanImports(readFileSync(file, "utf8")).map((one) => one.path).filter((path) => path.startsWith("."));
  return parts.map((path) => systemsOf(join(dirname(file), path), seen)).reduce((all, one) => all.filter((suffix) => one.includes(suffix)), own as string[]);
}
/** What the packages outside the UI give, each way in, and on which systems. */
function system(): string[] {
  const packages = readdirSync(join(ROOT, "packages")).filter((name) => name.startsWith("native-") && name !== "@meedwire/native-webgpu" && existsSync(join(ROOT, "packages", name, "src/index.ts"))).sort();
  const rows = packages.flatMap((name) => {
    const { exports } = JSON.parse(readFileSync(join(ROOT, "packages", name, "package.json"), "utf8")) as { exports: Record<string, string | { types: string }> };
    // A way in that is an object gives only types to the editor.
    return Object.entries(exports).flatMap(([way, path]) => {
      if (typeof path !== "string" || !path.endsWith(".ts")) return [];
      const file = join(ROOT, "packages", name, path), given = new Bun.Transpiler({ loader: "ts" }).scan(readFileSync(file, "utf8")).exports.sort(), has = systemsOf(file);
      return `| ${code(name + way.slice(1))} | ${codes(given)} | ${SYSTEMS.map(([suffix]) => has.includes(suffix) ? "sim" : (way === "./win32" || name === "@meedwire/native-background" && way !== ".") ? "não é daqui" : "ainda não").join(" | ")} |`;
    });
  });
  return [`| Pacote | Dá | ${SYSTEMS.map(([, name]) => name).join(" | ")} |`, `|---|---|${SYSTEMS.map(() => "---|").join("")}`, ...rows];
}
const html = htmlSupport();
function elements(seen: readonly Seen[]): string[] {
  const all = html.elements.map((one, i) => ({ tag: one.tag, seen: seen[i]! })), same = all.filter((one) => one.seen.state === "yes"), not = all.filter((one) => one.seen.state !== "yes");
  return [`**Com o estilo de nascença igual ao do Chrome:** ${codes(same.map((one) => one.tag))}.`, "", `**Aceitos, com outro estilo de nascença** (o CSS da página vale do mesmo jeito): ${codes(not.map((one) => one.tag))}.`];
}
function attributes(): string[] {
  const { missing, svg, missingSvg, shared, missingShared, events, missingEvents } = html, withOwn = html.elements.filter((one) => one.has.length > 0 || one.lacks.length > 0);
  return [`**Elementos que ainda não existem:** ${codes(missing)}. Um link é o componente ${code("Link")} de ${code("@meedwire/ts-native-ui")}.`, "",
    `**Desenho (${code("<svg>")}):** ${codes(svg)}. Ainda não: ${codes(missingSvg)}.`, "",
    `**Atributos de qualquer elemento:** ${codes(shared)}. Ainda não: ${codes(missingShared)}, ${code("data-*")}, ${code("aria-*")}.`, "",
    `**Eventos:** ${codes(events)}. Ainda não: ${codes(missingEvents)}.`, "",
    "| Elemento | Atributos próprios | Ainda não |", "|---|---|---|", ...withOwn.map((one) => `| ${code(`<${one.tag}>`)} | ${one.has.length === 0 ? "nenhum" : codes(one.has)} | ${one.lacks.length === 0 ? "nada" : codes(one.lacks)} |`)];
}
function properties(found: Drawn, seen: readonly Seen[]): string[] {
  const proved = seenProperties(seen), failed = seenProperties(seen, false), only = found.read.filter((name) => !proved.has(name) && !failed.has(name)), lacks = found.unread.filter((name) => !proved.has(name));
  return [`**O motor lê, mas o efeito não foi comparado aqui** (movimento, rolagem, e as que são parte de outra): ${codes(only)}.`, "",
    `<details><summary>As ${lacks.length} propriedades do Chrome que o motor ainda não lê</summary>`, "", `${codes(lacks)}.`, "", "As de desenho (`fill`, `stroke`, `cx`…) valem como atributo dentro de `<svg>`.", "", "</details>"];
}

if (has("names")) { askNode(); drawn("names", []); }
const answers = quick ? null : await askAll([...LANGUAGE, ...LIBRARY], scratchFolder("support-javascript")), found = drawn(quick ? "read" : "pictures", html.elements.map((one) => one.tag)), pictures = found.css !== null && found.elements !== null;
const nothing = [...(found.css ?? [])].flatMap((one, i) => one.state === "nothing" ? [CSS.flatMap((group) => group.drawings)[i]!.name] : []);
if (nothing.length > 0) throw new Error(`Chrome draws the same without these, and they prove nothing: ${nothing.join("; ")}`);
const unread = new Set(found.unread), carried = CSS.flatMap((group) => group.drawings).filter((one, i) => found.css?.[i]?.state === "yes" && propertiesOf(one.css).some((name) => unread.has(name))).map((one) => one.name);
if (carried.length > 0) throw new Error(`these are like Chrome by something else in them, since the engine does not read one of their properties: ${carried.join("; ")}`);
const sections: Section[] = [
  { name: "language", lines: answers && pieces(LANGUAGE, answers) }, { name: "library", lines: answers && pieces(LIBRARY, answers) }, { name: "modules", lines: modules() }, { name: "system", lines: system() },
  { name: "css", lines: pictures ? drawings(found.css!) : null }, { name: "properties", lines: pictures ? properties(found, found.css!) : null }, { name: "elements", lines: pictures ? elements(found.elements!) : null }, { name: "attributes", lines: attributes() },
];

const mark = (name: string): [string, string] => [`<!-- map:${name} -->`, `<!-- /map:${name} -->`];
let page = readFileSync(PAGE, "utf8");
const old: string[] = [];
for (const { name, lines } of sections) {
  if (lines === null) { console.log(`support-map: ${name} not asked${quick ? "" : " (no Chrome here)"}`); continue; }
  const [first, last] = mark(name), from = page.indexOf(first), to = page.indexOf(last);
  if (from < 0 || to < from) throw new Error(`${PAGE}: no place for ${name}`);
  const now = `${first}\n\n${lines.join("\n").trim()}\n\n${last}`, was = page.slice(from, to + last.length);
  if (now === was) continue;
  const before = new Set(was.split("\n"));
  old.push(`${name}:\n${now.split("\n").filter((line) => !before.has(line)).map((line) => `  now: ${line.slice(0, 400)}`).join("\n")}`);
  page = page.slice(0, from) + now + page.slice(to + last.length);
}
if (!has("check")) { writeFileSync(PAGE, page); console.log(`support-map: ${old.length} of ${sections.length} parts changed in ${PAGE}`); }
else if (old.length > 0) { console.log(`support-map: the page is old; run \`bun run support-map\`\n${old.join("\n")}`); process.exit(1); }
else console.log("support-map: the page says what happens");
