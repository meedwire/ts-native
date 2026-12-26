// An example of the repository on the engine without a window, with its fonts, icons and pictures, and the same page for Chrome: the
// elements that are on it now, in the state they are in. Runs in Bun with `scripts/dev/bun-engine-preload.ts`.
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import ts from "typescript";
import { mem } from "native:mem";
import { parse } from "@meedwire/ts-native-ui-css";
import { type UINode } from "@meedwire/ts-native-ui";
import { jsx } from "@meedwire/ts-native-ui/jsx-runtime";
import { attributeOn, childrenOf, isElement, isFragment, isListContent, textOf, valueNow, type UIElement, type UIPropChildren } from "../../packages/ts-native-ui/src/nodes.ts";
import { inlineStyleCss } from "../../packages/ts-native-ui/src/inline-style.ts";
import { sceneFrame, ScenePage, type SceneBox } from "../../packages/ts-native-ui-test/src/scene-page.ts";
import { fontDeclarations, readEntry, readStylesheets, rootRedirect } from "../../packages/ts-native-ui-app/src/entry.ts";
import { bakeAppFont, decodeAtlasRle, defaultFallbackFontPath } from "../../packages/ts-native-ui-app/src/font-bake/bake.ts";
import { SHEET_WIDTH, setAtlas } from "../../packages/ts-native-ui-engine/src/box-tree/ink.ts";
import { gradientCount, gradientTable, GRADIENT } from "../../packages/ts-native-ui-engine/src/box-tree/looks.ts";
import { reserveRegion } from "../../packages/ts-native-ui-engine/src/box-tree/memory.ts";
import {
  CUT, GROUP, MATRIX, PATCH, QUAD, SPACE, cutCount, cutTable, groupCount, groupTable, layerCount, matrixCount, matrixTable, patchCount, patchTable, spaceCount, spaceTable,
} from "../../packages/ts-native-ui-engine/src/box-tree/paint.ts";
import { pictureRead, pictureSized, wantedPictures } from "../../packages/ts-native-ui-engine/src/box-tree/pictures.ts";
import { RoutedPage, setRoutes } from "../../packages/ts-native-ui-engine/src/box-tree/routes.tsx";
import { textures, type Coverage } from "../../packages/ts-native-ui-engine/src/box-tree/raster.ts";
import { NODE, N_H, PX } from "../../packages/ts-native-ui-engine/src/box-tree/tables.ts";
import { P_ELEMENT, P_LIST, P_SIGNAL, addressOf, type Place } from "../../packages/ts-native-ui-engine/src/box-tree/tree.ts";
import { ntuiSvgAssetRegister } from "../../packages/ts-native-ui-engine/src/svg/svg-registry.ts";
import { APP_FACE_FIRST_ID, appFaceBake, appFaceCount, registerAppFontFace } from "../../packages/ts-native-ui-engine/src/text/app-fonts.ts";
import { FACE_NAMES } from "../../packages/ts-native-ui-engine/src/text/faces.ts";
import { removeScratch, scratchFolder } from "../../packages/ts-native-compiler/src/pipeline/cache-root.ts";
import { readPng, type Picture } from "./chrome.ts";
import { routesOf } from "./example-routes.ts";
import type { Step } from "../ui-chrome.ts";

const ROOT = resolve(import.meta.dir, "../.."), FONTS = resolve(ROOT, "packages/ts-native-ui-app/fonts"), GLYPHS = resolve(ROOT, "packages/ts-native-ui-engine/src/text/generated");
const coverages: Coverage[] = [];
// How far a channel on the GPU may be from the software model of its program.
const LEVELS = 3;

async function loadFonts(css: string, dirs: string[]): Promise<void> {
  for (const [i, name] of FACE_NAMES.entries()) {
    const module = await import(resolve(GLYPHS, `font-atlas-${name}.ts`)), atlas = module[`FONT_ATLAS_${name.replaceAll("-", "_").toUpperCase()}`];
    setAtlas(i, atlas);
    coverages[i] = { width: atlas.atlasWidth, height: atlas.atlasHeight, data: readFileSync(resolve(GLYPHS, `font-atlas-${name}.a8.bin`)) };
  }
  for (const font of fontDeclarations(css)) {
    const file = dirs.map((dir) => resolve(dir, font.assetPath)).find((one) => existsSync(one));
    if (file === undefined) continue;
    const spare = new Uint8Array(readFileSync(defaultFallbackFontPath(font.weight)));
    registerAppFontFace(font.family, font.weight, font.style, bakeAppFont(new Uint8Array(readFileSync(file)), { fallbackTtf: spare, fallbackMaxCodepoint: 126, label: font.family }));
  }
  for (let i = 0; i < appFaceCount(); i++) {
    const face = APP_FACE_FIRST_ID + i, bake = appFaceBake(face)!, { atlasWidth: width, atlasHeight: height } = bake;
    coverages[face] = { width, height, data: decodeAtlasRle(Buffer.from(bake.atlasRleBase64, "base64"), width * height) };
  }
}

// Any file the system reads, as pixels.
function decode(file: string): Picture {
  const out = resolve(scratchFolder("picture"), "picture.png"), ran = spawnSync("sips", ["-s", "format", "png", file, "--out", out], { encoding: "utf8" });
  if (ran.status !== 0) throw new Error(`${file}: ${ran.stderr}`);
  const picture = readPng(readFileSync(out));
  removeScratch(dirname(out));
  return picture;
}

// An element as Chrome builds it: [number or -1, tag, attributes, what is inside]. A string is a text.
type Copy = string | [number, string, Record<string, string>, Copy[]];
const NAMES: Record<string, string> = {
  className: "class", htmlFor: "for", readOnly: "readonly", maxLength: "maxlength", tabIndex: "tabindex", srcSet: "srcset", strokeWidth: "stroke-width", strokeLinecap: "stroke-linecap", strokeDasharray: "stroke-dasharray", strokeDashoffset: "stroke-dashoffset",
  strokeLinejoin: "stroke-linejoin", strokeMiterlimit: "stroke-miterlimit", fillRule: "fill-rule", fillOpacity: "fill-opacity", strokeOpacity: "stroke-opacity",
};
// Chrome has the fonts of this Mac and the engine only its own: what neither the app nor the engine brings is Roboto in both.
function withOwnFonts(css: string, brought: Set<string>): string {
  return css.replace(/@font-face\s*\{[^}]*\}|(font-family\s*:\s*)([^;}]+)/g, (whole, start: string | undefined, families: string) => {
    if (start === undefined) return whole;
    const kept = families.split(",").filter((one) => brought.has(one.trim().replace(/^["']|["']$/g, "").toLowerCase()));
    return `${start}${[...kept, "Roboto"].join(", ")}`;
  });
}
const SWITCHES = new Set(["disabled", "readOnly", "checked"]), SKIPPED = new Set(["children", "style", "key", "autoFocus", "defaultChecked", "crossOrigin", "crossorigin", "loading"]);

// Runs in Chrome: builds the page again and gives the box of each element, as they are without what turns or moves them.
const IN_CHROME = `
const SVG = "http://www.w3.org/2000/svg";
function build(copy, into, svg) {
  if (typeof copy === "string") { into.append(document.createTextNode(copy)); return; }
  const [number, tag, attributes, inside] = copy, own = svg || tag === "svg", e = own ? document.createElementNS(SVG, tag) : document.createElement(tag);
  for (const name in attributes) if (name !== "value") e.setAttribute(name, attributes[name]);
  if (attributes.value !== undefined) e.value = attributes.value;
  if (number >= 0) all[number] = e;
  for (const one of inside) build(one, e, own);
  into.append(e);
}
let all = [];
async function page({ copy, focus, scrolled, moving, rules, pointer }) {
  all = [];
  document.body.replaceChildren();
  document.getElementById("inline").textContent = rules;
  for (const one of copy) build(one, document.body, false);
  await document.fonts.ready;
  await Promise.all([...document.images].map((image) => image.decode().catch(() => 0)));
  if (focus >= 0) all[focus].focus({ preventScroll: true });
  for (const [n, x, y] of scrolled) { const e = n < 0 ? document.scrollingElement : all[n]; e.scrollLeft = x; e.scrollTop = y; }
  for (const [n, at] of moving) for (const one of all[n].getAnimations()) { one.pause(); one.currentTime = at; }
  const still = document.createElement("style");
  still.textContent = "* { transform: none !important; translate: none !important; rotate: none !important; scale: none !important; }";
  document.head.append(still);
  const boxes = all.map((e) => { const r = e.getBoundingClientRect(); return [r.x, r.y, r.width, r.height]; });
  still.remove();
  await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
  return boxes;
}`;

export class ExamplePage extends ScenePage {
  folder = "";
  css = "";
  // The families of its @font-face rules.
  brought = new Set<string>(["baloo2", "baloo 2", "quicksand"]);
  elementsNow: Place[] = [];

  static async open(entry: string, width: number, height: number, route: string | undefined): Promise<ExamplePage> {
    const about = readEntry(entry, readFileSync(entry, "utf8")), { css, dirs } = readStylesheets(entry, about.cssSpecifiers, { module: ts.ModuleKind.ESNext, moduleResolution: ts.ModuleResolutionKind.Bundler }, ROOT);
    const folder = dirname(entry), all = [...dirs, folder];
    await loadFonts(css, all);
    for (const file of new Bun.Glob("**/*.svg").scanSync(folder)) ntuiSvgAssetRegister(file, readFileSync(resolve(folder, file), "utf8"));
    let app: UINode;
    if (route === undefined) app = jsx((await import(entry)).default, {});
    else {
      const files = routesOf(entry), home = files.find((one) => one.routePath === "/"), away = home === undefined ? undefined : rootRedirect(home.sourcePath);
      const component = async (file: string) => (await import(file)).default;
      const rows = [];
      for (const one of files) if (one !== home || away === undefined) rows.push({ path: one.routeKind === "not-found" ? "" : one.routePath, layouts: await Promise.all(one.layoutChain.map(component)), page: await component(one.sourcePath) });
      setRoutes(rows, away ?? "");
      const { replace } = await import("@meedwire/ts-native-ui");
      if (route !== "/") replace(route);
      app = jsx(RoutedPage, {});
    }
    // A rule about places makes the engine keep what each place gave, which is what the copy for Chrome is made from. The bars of Chrome are hidden too.
    const page = new ExamplePage(app, parse(`${css}\n.ntui-kept:first-child { order: 0; } * { scrollbar-width: none !important; }`), width, height, 1, {});
    page.folder = folder;
    page.glyphs = (face) => coverages[face]!;
    page.behind = [255, 255, 255];
    for (const font of fontDeclarations(css)) page.brought.add(font.family.toLowerCase());
    page.css = withOwnFonts(css.replace(/url\(\s*["']?([^"')]+)["']?\s*\)/g, (whole, path: string) => {
      const file = /^\w+:/.test(path) ? undefined : all.map((dir) => resolve(dir, path)).find((one) => existsSync(one));
      return file === undefined ? whole : `url("file://${file}")`;
    }), page.brought);
    page.frames();
    page.wait(2000);
    return page;
  }
  override readPictures(): boolean {
    let any = false;
    // The first frames come before the folder is known.
    if (this.folder === undefined || this.folder === "") return false;
    for (const picture of wantedPictures.splice(0)) {
      const file = resolve(this.folder, picture.source.replace(/^\//, ""));
      if (!existsSync(file)) this.screen.tree.pictureFailed(picture.id, "no such file");
      else {
        const { width, height, data } = decode(file), address = reserveRegion(data.length + 4);
        for (let i = 0; i < data.length; i++) mem.writeU8(address, i, data[i]!);
        pictureSized(picture.id, width, height);
        this.screen.tree.pictureArrived(picture.id);
        pictureRead(picture.id, width, height, address);
      }
      this.screen.changed();
      any = true;
    }
    return any;
  }

  act(step: Step): void {
    if ("tap" in step) this.tapOn(this.boxNamed(step.tap));
    else if ("tapAt" in step) { const box = this.boxNamed(step.tapAt[0]); this.tap(box.x + step.tapAt[1], box.y + step.tapAt[2]); }
    else if ("type" in step) { this.tapOn(this.boxNamed(step.type[0])); this.type(step.type[1]); }
    else if ("scroll" in step) { const box = this.boxNamed(step.scroll[0]); this.wheel(box.x + box.width / 2, box.y + box.height / 2, 0, step.scroll[1]); }
    else if ("tapText" in step) {
      const line = this.lines().find((one) => one.seen && one.text.includes(step.tapText));
      if (line === undefined) throw new Error(`no text "${step.tapText}" to tap`);
      this.tapOn(line);
    } else {
      const words = "see" in step ? step.see : step.no, plain = (text: string): string => text.replace(/\s+/g, ""), seen = plain(this.lines().map((line) => line.text).join("")).includes(plain(words));
      if (seen !== "see" in step) throw new Error(seen ? `"${words}" is there` : `"${words}" is not there`);
      return;
    }
    this.wait(2000);
  }
  tapOn(box: SceneBox): void { this.tap(box.x + box.width / 2, box.y + box.height / 2); }
  boxNamed(selector: string): SceneBox {
    const found = this.elements(selector)[0];
    if (found === undefined) throw new Error(`no element ${selector}`);
    return found.box;
  }

  boxes(): (SceneBox & { name: string })[] {
    this.collect();
    return this.elementsNow.map((place) => ({ name: nameOf(place), ...this.boxOf(place) }));
  }
  private copies: Copy[] = [];
  private rules = "";
  private inside = new Map<Place, Place[]>();
  private collect(): void {
    this.elementsNow = [];
    this.rules = "";
    this.inside = new Map();
    const { places } = this.screen.tree;
    for (const place of places) if (place.outer !== undefined) { const list = this.inside.get(place.outer); if (list === undefined) this.inside.set(place.outer, [place]); else list.push(place); }
    this.copies = this.copy(places[0]!.content, places[0]!);
  }
  // What NODE gives. OUTER is the component, signal or list it came from; its places are in the order of the page, and each is taken once.
  private copy(node: UINode, outer: Place): Copy[] {
    if (typeof node === "string" || typeof node === "number") return [String(node)];
    if (isFragment(node)) return node.children.flatMap((one) => this.copy(one, outer));
    const place = this.take(node, outer);
    if (place.kind === P_ELEMENT && isElement(node)) return [this.element(node, place, outer)];
    return this.copy(place.kind === P_SIGNAL && isElement(node) ? node : place.content, place);
  }
  private take(node: UINode, outer: Place): Place {
    const list = this.inside.get(outer) ?? [], at = list.findIndex((one) => one.source === node), place = list[at];
    if (place === undefined) throw new Error(`an element of the page has no place: ${isElement(node) ? node.tagName : "component"}`);
    list.splice(0, at + 1);
    return place;
  }
  private rows(list: Place): Copy[] {
    const first = addressOf(list.node), last = first + (list.count - 1) * NODE, space = (n: number): Copy => [-1, "div", { style: `height:${mem.readI32(n, N_H) / PX}px;flex-shrink:0` }, []];
    return [space(first), ...(this.inside.get(list) ?? []).flatMap((row) => this.copy(row.content, row)), space(last)];
  }
  // What is inside E: rows, elements, or the text of its `value`. What is inside an <svg> has no places.
  private within(e: UIElement, outer: Place): Copy[] {
    if (isListContent(e)) return this.rows(this.take(e, outer));
    if (e.tagName === "svg") return this.drawing(e);
    if (e.children.length === 0 && e.tagName !== "input" && e.tagName !== "img") { const text = textOf(e.props.value); return text === "" ? [] : [text]; }
    return e.children.flatMap((one) => this.copy(one, outer));
  }
  private drawing(e: UIElement): Copy[] {
    return childrenOf(e.props.children as UIPropChildren).flatMap((one): Copy[] => isFragment(one) ? one.children.filter(isElement).map((x) => this.shape(x)) : isElement(one) ? [this.shape(one)] : []);
  }
  private shape(e: UIElement): Copy { return [-1, e.tagName, this.attributes(e), this.drawing(e)]; }
  private attributes(e: UIElement): Record<string, string> {
    const attributes: Record<string, string> = {};
    for (const [name, given] of Object.entries(e.props)) {
      if (SKIPPED.has(name) || /^on[A-Z]/.test(name) || (name === "value" && e.tagName !== "input")) continue;
      const value = valueNow(given), to = NAMES[name] ?? name;
      if (SWITCHES.has(name)) { if (name !== "checked" && attributeOn(e, name as "disabled")) attributes[to] = ""; }
      else if (typeof value === "string" || typeof value === "number") attributes[to] = String(value);
    }
    return attributes;
  }
  private element(e: UIElement, place: Place, outer: Place): Copy {
    const number = this.elementsNow.push(place) - 1, attributes = this.attributes(e);
    if (e.tagName === "input" && (place.checked ?? (attributeOn(e, "checked") || attributeOn(e, "defaultChecked")))) attributes["checked"] = "";
    if (e.props.style !== undefined) {
      const css = inlineStyleCss(e.props.style, `.ntui-${number}`), end = css.indexOf("}");
      attributes["style"] = withOwnFonts(css.slice(css.indexOf("{") + 1, end), this.brought);
      attributes["class"] = `${attributes["class"] ?? ""} ntui-${number}`.trim();
      this.rules += css.slice(end + 1);
    }
    // A component of the system is a box of no size of its own, whose inside is not of the page: nothing is drawn there.
    if (e.tagName === "native") return [number, "canvas", { ...attributes, width: "0", height: "0" }, []];
    return [number, e.tagName, attributes, this.within(e, outer)];
  }
  // For `page()` in Chrome, after `boxes()`.
  picture(): object {
    const numbers = new Map(this.elementsNow.map((place, i) => [place, i])), { places } = this.screen.tree, focus = this.screen.focus;
    return {
      copy: this.copies, rules: this.rules, focus: focus === undefined ? -1 : numbers.get(focus) ?? -1,
      scrolled: places.filter((place) => place.x !== 0 || place.y !== 0).map((place) => [numbers.get(place) ?? -1, place.x / PX, place.y / PX]),
      moving: places.filter((place) => place.motion !== undefined).map((place) => [numbers.get(place) ?? -1, this.clock - place.motion!.born]),
    };
  }
  chromeDocument(): string {
    const face = (file: string, weights: string): string => {
      const path = resolve(FONTS, file);
      if (!existsSync(path)) throw new Error(`no font in ${path}: Chrome would draw another in its place`);
      return `@font-face { font-family: Roboto; src: url("file://${path}"); font-weight: ${weights}; }`;
    };
    return `<!doctype html><html><head><meta charset="utf-8"><base href="file://${this.folder}/">
<style>${face("Roboto-Regular.ttf", "100 599")} ${face("Roboto-Bold.ttf", "600 900")}
html, body { margin: 0; padding: 0; } body { font-family: Roboto; font-size: 16px; color: #000; } canvas { display: block; background: #000; }</style>
<style>${this.css}</style><style id="inline"></style><style>* { transition: none !important; caret-color: transparent !important; }</style>
<script>${IN_CHROME}</script></head><body></body></html>`;
  }
  drawn(): Picture { return { width: this.screen.width, height: this.screen.height, data: this.pixels() }; }
  // The same frame drawn by the GPU program, as `packages/ts-native-ui-gpu/tools/quad-page.ts`: 14 counts, each table, the sheet, and the
  // textures (number, width, height, texels). "" when it
  // is the picture DRAWN too.
  onGpu(drawn: Picture, tool: string, file: string, levels = LEVELS): string {
    const { quads, sheet } = sceneFrame(), head = Buffer.alloc(56), table = (address: number, bytes: number): Buffer => Buffer.from(Array.from({ length: bytes }, (_, i) => mem.readU8(address, i)));
    const images = textures.flatMap((one, id) => {
      if (one === undefined) return [];
      const said = Buffer.alloc(12);
      [id, one.width, one.height].forEach((v, i) => said.writeInt32LE(v, i * 4));
      return [said, table(one.address, one.width * one.height * 4)];
    });
    [drawn.width, drawn.height, this.count, spaceCount, matrixCount, gradientCount, groupCount, layerCount, cutCount, SHEET_WIDTH, sheet.height, images.length / 2, patchCount, 0].forEach((v, i) => head.writeInt32LE(v, i * 4));
    writeFileSync(`${file}.in`, Buffer.concat([
      head, table(quads, this.count * QUAD), table(spaceTable, spaceCount * SPACE), table(matrixTable, matrixCount * MATRIX), table(gradientTable, gradientCount * GRADIENT), table(groupTable, groupCount * GROUP),
      table(cutTable, cutCount * CUT), table(patchTable, patchCount * PATCH), sheet.data, ...images,
    ]));
    const ran = spawnSync(tool, [`${file}.in`, `${file}.out`], { encoding: "utf8" });
    if (!ran.stdout.includes("QUAD_PAGE_DONE")) return `GPU: ${ran.stdout}${ran.stderr}`;
    const got = readFileSync(`${file}.out`);
    let apart = 0, worst = 0, first = "";
    for (let i = 0; i < drawn.data.length; i++) {
      const by = Math.abs(got[i]! - drawn.data[i]!);
      if (by > levels) { apart += 1; if (by > worst) { worst = by; first = `${(i >> 2) % drawn.width},${Math.floor((i >> 2) / drawn.width)}: ${got[i]} for ${drawn.data[i]}`; } }
    }
    return apart === 0 ? "" : `GPU: ${apart} values apart, worst at ${first}`;
  }
}
function nameOf(place: Place): string {
  const e = place.element!;
  return e.id !== "" ? `#${e.id}` : `${e.tagName}${e.className === "" ? "" : `.${e.className.split(" ").join(".")}`}`;
}
