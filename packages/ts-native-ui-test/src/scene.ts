// Testes de cena: `describeScene(nome, (scene) => ...)` monta uma pagina no motor de verdade e pergunta o que ela mostra e faz. Uma cena tem
// UMA pagina viva do comeco ao fim, como no aparelho: cada acao muda a que esta la. Contrato em documentation/reference/SCENE_TEST_API.md.
import "native:string";
import { console } from "native:console";
import { getContentRevision, type UINode } from "@meedwire/ts-native-ui";
import { jsx } from "@meedwire/ts-native-ui/jsx-runtime";
import { parse } from "@meedwire/ts-native-ui-css";
import { POINTER_CANCEL, POINTER_DOWN, POINTER_MOVE, POINTER_UP } from "@meedwire/ts-native-ui-engine/box-tree/screen";
import { PX } from "@meedwire/ts-native-ui-engine/box-tree/tables";
import type { Place } from "@meedwire/ts-native-ui-engine/box-tree/tree";
import { showIconWords } from "@meedwire/ts-native-ui-engine/box-tree/icon-words";
import { appFontBakeForPath, registerAppFontBake, registerAppFontFace } from "@meedwire/ts-native-ui-engine/text/app-fonts";
import {
  PixelFrame, PixelImage, PixelPoint, PixelRect, pixelAverageMismatch, pixelBlankMismatch, pixelColorMismatch, pixelGradientMismatch, pixelImageMismatch, pixelPaintedMismatch, pixelQuadMismatch,
} from "./scene-pixels.ts";
import { sceneApiHtmlToUiNode } from "./scene-html.ts";
import { ScenePage, sceneColor, sceneHex, sceneBoxesArranged, sceneNameOf, sceneNodesWritten, shared, type SceneBox, type SceneElement, type SceneLine, type SceneShape, type SceneTouch } from "./scene-page.ts";
import type {
  SceneActionContext, SceneComputedStyleExpectation, SceneDispatchExpectation, SceneExpectedBox, SceneExpectedComputedStyle, SceneExpectedComputedStyleText, SceneExpectedDispatch, SceneExpectedFrame, SceneFingerStep,
  SceneExpectedPaintCommand, SceneExpectedPerformanceBudget, SceneExpectedTextLine, SceneExpectedTextRun, SceneExpectedTransaction, SceneExpectedWork, SceneFailureExpectation, SceneFrameExpectation, SceneHitExpectation,
  SceneLayoutExpectation, ScenePaintExpectation, ScenePerformanceExpectation, ScenePixelElementExpectation, ScenePixelExpectation, ScenePixelRegionExpectation, SceneScrollTarget, SceneTestBuilder,
  SceneTestEnvironment, SceneTestFixtureApi, SceneTestFonts, SceneTestColorScheme, SceneTestImageAsset, SceneTextExpectation, SceneTransactionExpectation } from "./scene-types.ts";

export { sceneApiHtmlToUiNode } from "./scene-html.ts";
export { ScenePage, sceneBoxesArranged, sceneNodesWritten, type SceneBox, type SceneElement } from "./scene-page.ts";
export { SCENE_IMAGE_FLAG_PLACEHOLDER, SCENE_IMAGE_FLAG_RESOLVED } from "./scene-types.ts";
export type * from "./scene-types.ts";
export {
  NTUI_INPUT_KEY_BACKSPACE, NTUI_INPUT_KEY_DELETE, NTUI_INPUT_KEY_END, NTUI_INPUT_KEY_ENTER, NTUI_INPUT_KEY_ESCAPE, NTUI_INPUT_KEY_HOME, NTUI_INPUT_KEY_LEFT, NTUI_INPUT_KEY_RIGHT, NTUI_INPUT_KEY_SELECT_ALL, NTUI_INPUT_KEY_TAB, NTUI_INPUT_KEY_UP, NTUI_INPUT_KEY_DOWN,
  NTUI_INPUT_MOD_ALT, NTUI_INPUT_MOD_CTRL, NTUI_INPUT_MOD_META, NTUI_INPUT_MOD_SHIFT,
  ntuiInputCaret, ntuiInputFocusedKey, ntuiInputGetValue, ntuiInputHasSelection, ntuiInputSelectionEnd, ntuiInputSelectionStart,
} from "@meedwire/ts-native-ui-engine/input/text-editing";
export { ntuiSvgAssetRegister } from "@meedwire/ts-native-ui-engine/svg/svg-registry";

// Os arquivos de imagem que a cena diz ter; um que falta fica pendente para sempre.
export const fixture: SceneTestFixtureApi = {
  image: (options: { width: number; height: number; fill: string }): SceneTestImageAsset => ({ kind: "image", width: options.width, height: options.height, fill: options.fill }),
  brokenImage: (options: { reason: string }): SceneTestImageAsset => ({ kind: "image", width: 0, height: 0, fill: "", failure: options.reason }),
};

type SceneTarget = string | { x: number; y: number };
interface SceneAct { before: number; after: number; written: number; arranged: number; touch: SceneTouch | undefined; moved: Place | undefined; ran: boolean }

// Um componente e um no da arvore, e so roda quando a pagina chega nele: e o modo do motor.

const PIXEL_TOLERANCE = 2;
let sceneRoot: (() => UINode) | undefined = undefined;
function SceneApp(): UINode { return sceneRoot === undefined ? jsx("div", {}) : sceneRoot(); }
// Uma pagina so de marcacao e folha, para quem mede caixas (a regua de CSS). Uma por vez: feche antes de abrir a proxima.
export function openHtmlPage(markup: string, source: string, width: number, height: number): ScenePage {
  sceneRoot = (): UINode => sceneApiHtmlToUiNode(markup);
  return new ScenePage(jsx(SceneApp, {}), parse(source), width, height, 1, {});
}

// As medidas do motor sao multiplos de 1/64 px, a unidade do navegador: menos que 1/512 nao e diferenca.
function near(a: number, b: number, tolerance: number): boolean { return (a >= b ? a - b : b - a) <= tolerance + 1 / 512; }
// Com ate tres casas: 1/64 px cabe, o resto do ponto flutuante nao.
function said(v: number): string { return String(Math.round(v * 1000) / 1000); }
function boxSaid(b: SceneExpectedBox): string { return said(b.x) + "," + said(b.y) + " " + said(b.width) + "x" + said(b.height); }

class SceneRun {
  name: string;
  environment: SceneTestEnvironment = {};
  assetsByName: Record<string, SceneTestImageAsset> = {};
  markup = "";
  source = "";
  factory: (() => UINode) | undefined = undefined;
  // undefined: tem que ser montada de novo.
  live: ScenePage | undefined = undefined;
  acting: SceneAct | undefined = undefined;
  actName = "";
  // Dentro de `expectFailure`: a primeira falha, em vez de parar.
  catching = 0;
  caught = "";
  lastTap = "";

  constructor(name: string) { this.name = name; }

  fail(message: string): never {
    const whole = "[ts-native-ui-test] scene " + this.name + ": " + message;
    if (this.catching === 0) console.log(whole);
    throw new Error(whole);
  }
  tolerance(): number { return this.environment.tolerance ?? 0.01; }

  // A pagina.
  page(): ScenePage {
    const known = this.live;
    if (known !== undefined) { known.catchUp(); return known; }
    const sheet = parse(this.source), viewport = this.environment.viewport, markup = this.markup, factory = this.factory;
    for (const rule of sheet.fontFaces) for (const from of rule.sources) {
      const bake = appFontBakeForPath(from.url);
      if (bake !== undefined && bake.words.length > 0) showIconWords();
      if (bake !== undefined) registerAppFontFace(rule.family, rule.weight, rule.style, bake);
    }
    sceneRoot = factory ?? ((): UINode => sceneApiHtmlToUiNode(markup));
    const made = new ScenePage(jsx(SceneApp, {}), sheet, viewport?.width ?? 320, viewport?.height ?? 640, viewport?.density ?? 1, this.assetsByName, this.environment.colorScheme === "dark");
    this.live = made;
    return made;
  }
  drop(): void { this.live?.close(); this.live = undefined; }
  env(environment: SceneTestEnvironment): void { this.drop(); this.environment = environment; }
  fonts(fonts: SceneTestFonts): void { this.drop(); for (const entry of fonts) registerAppFontBake(entry.path, entry.bake); }
  assets(assets: Record<string, SceneTestImageAsset>): void { this.drop(); this.assetsByName = assets; }
  css(source: string): void { this.drop(); this.source = source; }
  html(markup: string): void {
    if (this.factory !== undefined) this.fail("scene.html nao pode ser usado junto com scene.root");
    this.drop();
    this.markup = markup;
  }
  root(factory: () => UINode): void {
    if (this.markup.length > 0) this.fail("scene.root nao pode ser usado junto com scene.html");
    this.drop();
    this.factory = factory;
  }

  // Acoes.
  action(name: string, run: (action: SceneActionContext) => void): void {
    const outer = this.acting, outerName = this.actName, now = getContentRevision();
    this.page();
    this.acting = { before: now, after: now, written: 0, arranged: 0, touch: undefined, moved: undefined, ran: false };
    this.actName = name;
    run(this);
    this.acting = outer;
    this.actName = outerName;
  }
  act(): SceneAct { return this.acting ?? this.fail("API de action chamada fora de scene.action"); }
  // O que `what` faz a pagina, com a revisao do conteudo de antes e de depois.
  doing(what: (page: ScenePage, act: SceneAct) => void): void {
    const act = this.act(), page = this.page(), written = sceneNodesWritten(), arranged = sceneBoxesArranged();
    act.before = getContentRevision();
    what(page, act);
    act.written = sceneNodesWritten() - written;
    act.arranged = sceneBoxesArranged() - arranged;
    act.after = getContentRevision();
  }
  pointOf(target: SceneTarget): { x: number; y: number } {
    if (typeof target !== "string") return target;
    const box = this.element(target).box;
    return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  }
  click(target: SceneTarget): void { const at = this.pointOf(target); this.doing((page, act) => { act.touch = page.tap(at.x, at.y); act.moved = undefined; act.ran = true; }); }
  hover(target: SceneTarget): void { const at = this.pointOf(target); this.doing((page) => page.hover(at.x, at.y)); }
  pointerLeave(): void { this.doing((page) => page.hover(-1, -1)); }
  press(target: SceneTarget): void { const at = this.pointOf(target); this.doing((page) => page.press(at.x, at.y)); }
  drag(from: SceneTarget, to: { x: number; y: number }): void { const at = this.pointOf(from); this.doing((page) => page.drag(at.x, at.y, to.x, to.y)); }
  release(): void { this.doing((page) => page.release()); }
  finger(what: SceneFingerStep, target: SceneTarget, id = 0): void {
    const at = this.pointOf(target);
    this.doing((page) => page.finger(what === "down" ? POINTER_DOWN : what === "move" ? POINTER_MOVE : what === "up" ? POINTER_UP : POINTER_CANCEL, at.x, at.y, id));
  }
  advanceTime(ms: number): void { this.doing((page) => page.wait(ms)); }
  undo(): void { this.doing((page) => page.undo()); }
  colorScheme(scheme: SceneTestColorScheme): void { this.doing((page) => page.showDark(scheme === "dark")); }
  paste(text: string): void { this.doing((page) => page.paste(text)); }
  type(text: string): void { this.doing((page) => page.type(text)); }
  key(keyCode: number): void { this.doing((page) => page.key(keyCode, 0)); }
  keyWithModifiers(keyCode: number, modifiers: number): void { this.doing((page) => page.key(keyCode, modifiers)); }
  scroll(target: SceneTarget, delta: SceneScrollTarget): void {
    const at = this.pointOf(target);
    this.doing((page, act) => {
      const below = page.nameAt(at.x, at.y), moved = page.wheel(at.x, at.y, delta.deltaX ?? 0, delta.deltaY ?? 0);
      act.touch = { handled: moved !== undefined, handler: "", target: below, currentTarget: sceneNameOf(moved) };
      act.moved = moved;
      act.ran = true;
    });
  }

  // Caixas.
  element(selector: string): SceneElement {
    const all = this.page().elements(selector), first = all[0];
    if (first === undefined) return this.fail("selector sem correspondencia: " + selector);
    return all.length > 1 ? this.fail("selector ambiguo: " + selector) : first;
  }
  expectLayoutToMatchBox(selector: string, expected: SceneExpectedBox): void {
    const box = this.element(selector).box, all = " (caixa " + boxSaid(box) + ")";
    this.sameNumber(selector + " box.x", expected.x, box.x, all);
    this.sameNumber(selector + " box.y", expected.y, box.y, all);
    this.sameNumber(selector + " box.width", expected.width, box.width, all);
    this.sameNumber(selector + " box.height", expected.height, box.height, all);
  }
  sameNumber(what: string, expected: number | undefined, actual: number, more = ""): void {
    if (expected !== undefined && !near(expected, actual, this.tolerance())) this.fail(what + " esperado " + said(expected) + ", recebido " + said(actual) + more);
  }
  // `width` e `height` sao da caixa que `box-sizing` diz: a de dentro ou a da borda.
  sameSize(what: string, expected: number | undefined, whole: number, edges: number): void { if (expected !== undefined && !near(expected, whole - edges, this.tolerance())) this.sameNumber(what, expected, whole); }
  sameText(what: string, expected: string | undefined, actual: string): void { if (expected !== undefined && expected !== actual) this.fail(what + " esperado " + expected + ", recebido " + actual); }
  sameColor(what: string, expected: string | undefined, actual: number): void { if (expected !== undefined && sceneColor(expected) !== actual) this.fail(what + " esperado " + expected + ", recebido " + sceneHex(actual)); }
  expectLayout(selector: string): SceneLayoutExpectation { return { toMatchBox: (expected: SceneExpectedBox): void => this.expectLayoutToMatchBox(selector, expected) }; }

  // O ultimo endereco que um `<a>` abriu fora do app; "" = nenhum.
  expectOpenedLink(address: string): void { this.sameText("endereco aberto", address, this.page().opened.at(-1) ?? ""); }

  // Texto.
  linesIn(box: SceneBox): SceneLine[] {
    const slack = this.tolerance();
    return this.page().lines().filter((line) => line.text.length > 0 && line.x >= box.x - slack && line.y >= box.y - slack && line.x < box.x + box.width + slack && (line.y < box.y + box.height - slack || box.height <= slack));
  }
  expectTextToHaveLines(selector: string, expected: SceneExpectedTextLine[]): void {
    const lines = this.linesIn(this.element(selector).box);
    let count = 0, at = 0;
    for (const line of expected) count += Math.max(1, line.runs?.length ?? 0);
    if (lines.length === 0) this.fail("comando de texto ausente: " + selector + " textos=" + this.textsSaid());
    if (lines.length !== count) this.fail(selector + " text.runCount divergente: esperado " + count + ", recebido " + lines.length + " textos=" + lines.map((line) => "[" + line.text + "]").join(""));
    for (let i = 0; i < expected.length; i++) {
      const line = expected[i]!, runs: SceneExpectedTextRun[] = line.runs === undefined || line.runs.length === 0 ? [line] : line.runs;
      for (let k = 0; k < runs.length; k++) { this.sameRun(selector + " line[" + i + "].run[" + k + "]", line, runs[k]!, k, lines[at]!); at += 1; }
    }
  }
  sameRun(what: string, line: SceneExpectedTextLine, run: SceneExpectedTextRun, k: number, actual: SceneLine): void {
    this.sameText(what + ".text divergente:", run.text.trim(), actual.text);
    this.sameNumber(what + ".x divergente:", run.x ?? (k === 0 ? line.x : undefined), actual.x);
    this.sameNumber(what + ".y divergente:", run.y ?? line.y, actual.y);
    this.sameNumber(what + ".height divergente:", run.height ?? line.height, actual.height);
    this.sameNumber(what + ".boxWidth divergente:", run.boxWidth, actual.width);
    this.sameNumber(what + ".fontSize divergente:", run.fontSize, actual.fontSize);
    this.sameNumber(what + ".fontWeight divergente:", run.fontWeight, actual.weight);
    this.sameColor(what + ".color divergente:", run.color, actual.color);
    this.sameText(what + ".textAlign divergente:", run.textAlign, actual.align);
    this.sameText(what + ".fontFamily divergente:", run.fontFamily, actual.family);
    this.sameText(what + ".fontStyle divergente:", run.fontStyle, actual.italic);
  }
  textsSaid(): string { return this.page().lines().slice(0, 16).map((line) => "[" + line.text + "]@" + said(line.x) + "," + said(line.y)).join(""); }
  expectText(selector: string): SceneTextExpectation { return { toHaveLines: (expected: SceneExpectedTextLine[]): void => this.expectTextToHaveLines(selector, expected) }; }

  // Pintura.
  sameBox(box: SceneBox, expected: SceneExpectedPaintCommand): boolean {
    // Uma forma vai para a tela em pixels inteiros do aparelho.
    const scale = this.scale(), slack = (v: number | undefined): number => this.tolerance() + (v === undefined || Number.isInteger(v * scale) ? 0 : 1 / scale);
    return near(expected.x ?? box.x, box.x, slack(expected.x)) && near(expected.y ?? box.y, box.y, slack(expected.y)) && near(expected.width ?? box.width, box.width, slack(expected.width)) && near(expected.height ?? box.height, box.height, slack(expected.height));
  }
  paints(expected: SceneExpectedPaintCommand): boolean {
    const page = this.page(), op = expected.op, box = expected.selector === undefined ? undefined : this.element(expected.selector).box, color = expected.color === undefined ? undefined : sceneColor(expected.color);
    if (op === "drawText") {
      const lines = (box === undefined ? page.lines() : this.linesIn(box)).filter((line) => line.seen);
      return lines.some((line) => (expected.text === undefined || line.text === expected.text) && (color === undefined || color === line.color)
        && (expected.x === undefined || near(expected.x, line.x, this.tolerance())) && (expected.y === undefined || near(expected.y, line.y, this.tolerance())));
    }
    const shapes = page.shapes();
    if (op === "clipPushRect" || op === "clipPushRRect" || op === "clipPop") {
      const clips = shapes.map((shape) => ({ clip: shape.clip, round: shape.round }));
      for (const line of page.lines()) clips.push({ clip: line.clip, round: 0 });
      return clips.some(({ clip, round }) => {
        if (clip.x === 0 && clip.y === 0 && clip.width === page.screen.width && clip.height === page.screen.height) return false;
        if (op === "clipPop") return true;
        if ((op === "clipPushRRect") !== (round > 0)) return false;
        if (expected.radius !== undefined && !near(expected.radius, round, this.tolerance())) return false;
        return (box === undefined || this.sameBox(clip, { op, x: box.x, y: box.y, width: box.width, height: box.height })) && this.sameBox(clip, expected);
      });
    }
    return shapes.some((shape) => this.paintsShape(shape, expected, box, color));
  }
  paintsShape(shape: SceneShape, expected: SceneExpectedPaintCommand, box: SceneBox | undefined, color: number | undefined): boolean {
    if (shape.kind !== (expected.op === "drawImage" ? "image" : expected.op === "drawRect" || expected.radius === 0 ? "rect" : "box") || !this.sameBox(shape.box, expected)) return false;
    if (color !== undefined && color !== shape.color) return false;
    if (expected.radius !== undefined && !near(expected.radius, shape.kind === "image" ? shape.round : shape.radius, this.tolerance())) return false;
    if (expected.src !== undefined && expected.src !== shape.source) return false;
    const part = shape.part, slack = 0.001;
    if (!near(expected.uvX ?? part.x, part.x, slack) || !near(expected.uvY ?? part.y, part.y, slack) || !near(expected.uvWidth ?? part.width, part.width, slack) || !near(expected.uvHeight ?? part.height, part.height, slack)) return false;
    if (box === undefined) return true;
    if (shape.kind === "image") { const inside = shared(shape.box, box); return near(inside.width, shape.box.width, this.tolerance()) && near(inside.height, shape.box.height, this.tolerance()); }
    const x = box.x + box.width / 2, y = box.y + box.height / 2;
    return x >= shape.box.x && y >= shape.box.y && x < shape.box.x + shape.box.width && y < shape.box.y + shape.box.height;
  }
  paintSaid(): string {
    const shapes = this.page().shapes().slice(0, 16).map((shape) => shape.kind + ":" + (shape.kind === "image" ? shape.source : sceneHex(shape.color)) + "@" + boxSaid(shape.box));
    return shapes.join("|") + " textos=" + this.textsSaid();
  }
  expectPaintToContainCommands(expected: SceneExpectedPaintCommand[]): void {
    for (let i = 0; i < expected.length; i++) if (!this.paints(expected[i]!)) this.fail("paint nao contem comando esperado no indice " + i + ": " + commandSaid(expected[i]!) + " comandos=" + this.paintSaid());
  }
  expectPaint(): ScenePaintExpectation {
    return {
      toContainCommands: (expected: SceneExpectedPaintCommand[]): void => this.expectPaintToContainCommands(expected),
      notToContainCommands: (unexpected: SceneExpectedPaintCommand[]): void => {
        for (let i = 0; i < unexpected.length; i++) if (this.paints(unexpected[i]!)) this.fail("paint contem comando PROIBIDO no indice " + i + ": " + commandSaid(unexpected[i]!) + " comandos=" + this.paintSaid());
      },
    };
  }

  // Toque, trabalho e quadro.
  expectHitTestToBe(point: { x: number; y: number }, selector: string | null): void {
    const name = this.page().nameAt(point.x, point.y), actual = name.length === 0 ? null : name;
    if (actual !== selector) this.fail("hitTest(" + point.x + "," + point.y + ") esperado " + selector + ", recebido " + actual);
  }
  expectHitTest(point: { x: number; y: number }): SceneHitExpectation { return { toBe: (selector: string | null): void => this.expectHitTestToBe(point, selector) }; }
  expectPerformanceToRespect(expected: SceneExpectedPerformanceBudget): void {
    const page = this.page(), drawn = page.shapes(false).length + page.lines(false).length, elements = page.elementCount();
    if (expected.drawCalls !== undefined && drawn > expected.drawCalls) this.fail("performance.drawCalls limite " + expected.drawCalls + ", recebido " + drawn);
    if (expected.pictureUploads !== undefined && page.uploads > expected.pictureUploads) this.fail("performance.pictureUploads limite " + expected.pictureUploads + ", recebido " + page.uploads);
    if (expected.layoutElements !== undefined && elements > expected.layoutElements) this.fail("performance.layoutElements limite " + expected.layoutElements + ", recebido " + elements);
  }
  expectPerformance(): ScenePerformanceExpectation { return { toRespect: (expected: SceneExpectedPerformanceBudget): void => this.expectPerformanceToRespect(expected) }; }
  // A pagina como esta e igual a mesma montada do zero.
  expectFrameToMatch(expected: SceneExpectedFrame): void {
    const why = expected.parity === true ? this.page().differs() : "";
    if (why.length > 0) this.fail("o quadro difere da pagina montada do zero: " + why);
  }
  expectFrame(): SceneFrameExpectation { return { toMatch: (expected: SceneExpectedFrame): void => this.expectFrameToMatch(expected) }; }

  // O que a acao fez.
  expectDispatchToMatch(expected: SceneExpectedDispatch): void {
    const act = this.act(), touch = act.touch, moved = act.moved;
    if (touch === undefined) return this.fail("action " + this.actName + " ainda nao executou dispatch");
    if (expected.handled !== undefined && expected.handled !== touch.handled) this.fail("dispatch.handled divergente: esperado " + expected.handled + ", recebido " + touch.handled);
    this.sameText("dispatch.handler divergente:", expected.handler, touch.handler);
    this.sameText("dispatch.target divergente:", expected.target, touch.target);
    this.sameText("dispatch.currentTarget divergente:", expected.currentTarget, touch.currentTarget);
    this.sameText("dispatch.scrollKey divergente:", expected.scrollKey, sceneNameOf(moved));
    this.sameNumber("dispatch.scrollLeft divergente:", expected.scrollLeft, (moved?.x ?? 0) / PX);
    this.sameNumber("dispatch.scrollTop divergente:", expected.scrollTop, (moved?.y ?? 0) / PX);
  }
  expectDispatch(): SceneDispatchExpectation { return { toMatch: (expected: SceneExpectedDispatch): void => this.expectDispatchToMatch(expected) }; }
  expectWorkToRespect(expected: SceneExpectedWork): void {
    const act = this.act();
    if (expected.written !== undefined && act.written > expected.written) this.fail("trabalho: nos escritos limite " + expected.written + ", recebido " + act.written);
    if (expected.arranged !== undefined && act.arranged > expected.arranged) this.fail("trabalho: caixas arrumadas limite " + expected.arranged + ", recebido " + act.arranged);
  }
  expectTransactionToMatch(expected: SceneExpectedTransaction): void {
    const act = this.act(), delta = act.after - act.before;
    if (expected.contentRevisionDelta !== undefined && expected.contentRevisionDelta !== delta) this.fail("transaction.contentRevisionDelta divergente: esperado " + expected.contentRevisionDelta + ", recebido " + delta);
  }
  expectTransaction(): SceneTransactionExpectation { return { toMatch: (expected: SceneExpectedTransaction): void => this.expectTransactionToMatch(expected) }; }

  // Estilo calculado, lido do registro que o layout e a pintura usam.
  expectComputedStyleToMatch(selector: string, expected: SceneExpectedComputedStyle): void {
    const style = this.page().computed(this.element(selector).place), what = selector + " computedStyle.";
    this.sameText(what + "display divergente:", expected.display, style.display);
    this.sameSize(what + "width divergente:", expected.width, style.width, style.edgesX);
    this.sameSize(what + "height divergente:", expected.height, style.height, style.edgesY);
    this.sameNumber(what + "padding divergente:", expected.padding, style.padding);
    this.sameNumber(what + "gap divergente:", expected.gap, style.gap);
    this.sameNumber(what + "borderRadius divergente:", expected.borderRadius, style.borderRadius);
    this.sameNumber(what + "fontSize divergente:", expected.fontSize, style.fontSize);
    this.sameNumber(what + "lineHeight divergente:", expected.lineHeight, style.lineHeight);
    this.sameColor(what + "backgroundColor divergente:", expected.backgroundColor, style.backgroundColor);
    this.sameColor(what + "color divergente:", expected.color, style.color);
  }
  expectComputedStyleTextToMatch(selector: string, expected: SceneExpectedComputedStyleText): void {
    this.expectComputedStyleToMatch(selector, {
      display: expected.display, width: pxOf(expected.width), height: pxOf(expected.height), padding: pxOf(expected.padding), gap: pxOf(expected.gap), borderRadius: pxOf(expected.borderRadius ?? expected["border-radius"]),
      backgroundColor: expected.backgroundColor ?? expected["background-color"], color: expected.color, fontSize: pxOf(expected.fontSize ?? expected["font-size"]), lineHeight: pxOf(expected["line-height"]),
    });
  }
  expectComputedStyle(selector: string): SceneComputedStyleExpectation {
    return {
      toMatch: (expected: SceneExpectedComputedStyle): void => this.expectComputedStyleToMatch(selector, expected),
      toMatchText: (expected: SceneExpectedComputedStyleText): void => this.expectComputedStyleTextToMatch(selector, expected),
    };
  }

  // Uma falha esperada: `run` descreve outra cena, sem nada desta.
  expectFailure(name: string, run: (scene: SceneTestBuilder) => void): SceneFailureExpectation {
    const inner = new SceneRun(this.name);
    this.drop();
    inner.environment = this.environment; inner.assetsByName = this.assetsByName; inner.markup = this.markup; inner.source = this.source; inner.factory = this.factory;
    inner.catching = 1;
    let caught = "";
    try { run(inner); } catch (error) { caught = error instanceof Error ? error.message : String(error); }
    inner.drop();
    if (caught.length === 0) this.fail("expectFailure(\"" + name + "\") nao capturou falha");
    return { toContain: (expected: string[]): void => { for (const part of expected) if (caught.indexOf(part) < 0) this.fail("expectFailure(\"" + name + "\") esperava trecho \"" + part + "\" em: " + caught); } };
  }
  expectFailureToContain(name: string, run: (scene: SceneTestBuilder) => void, expected: string[]): void { this.expectFailure(name, run).toContain(expected); }

  // Pixels: o que a GPU pintaria, sem glifos (nao ha fonte aqui).
  scale(): number { return this.environment.viewport?.density ?? 1; }
  renderPixels(): PixelFrame { return new PixelFrame(this.pixelsIn(undefined)); }
  // O quadro com so essa parte pintada.
  pixelsIn(part: PixelRect | undefined): PixelImage {
    const page = this.page(), scale = this.scale();
    const area = part === undefined ? undefined : [part.x, part.y, part.x + part.width, part.y + part.height];
    return new PixelImage(Math.round(page.screen.width * scale), Math.round(page.screen.height * scale), page.pixels(area));
  }
  rectOf(target: string | SceneExpectedBox): PixelRect {
    const scale = this.scale(), box: SceneExpectedBox = typeof target === "string" ? this.element(target).box : target;
    return new PixelRect(box.x * scale, box.y * scale, box.width * scale, box.height * scale);
  }
  none(message: string): void { if (message.length > 0) this.fail(message); }
  expectMoving(moving: boolean): void {
    if (this.page().goesOn() !== moving) this.fail(moving ? "nenhuma animacao esta correndo" : "ainda ha animacao correndo");
  }
  expectPixelToBeColor(x: number, y: number, color: string, tolerance?: number): void {
    const px = Math.floor(x * this.scale()), py = Math.floor(y * this.scale());
    this.none(pixelColorMismatch(this.pixelsIn(new PixelRect(px, py, 1, 1)), px, py, color, tolerance ?? PIXEL_TOLERANCE));
  }
  expectPixel(x: number, y: number): ScenePixelExpectation { return { toBeColor: (color: string, tolerance?: number): void => this.expectPixelToBeColor(x, y, color, tolerance) }; }
  expectRegion(target: string | SceneExpectedBox): ScenePixelRegionExpectation {
    const rect = this.rectOf(target);
    return {
      toHaveAverageColor: (color: string, tolerance?: number): void => this.none(pixelAverageMismatch(this.pixelsIn(rect), rect, color, tolerance ?? PIXEL_TOLERANCE)),
      toHaveGradient: (from: string, to: string, axis: string, tolerance?: number): void => this.none(pixelGradientMismatch(this.pixelsIn(rect), rect, from, to, axis, tolerance ?? PIXEL_TOLERANCE)),
      toBeTransformedBox: (quad: PixelPoint[], color: string, tolerance?: number): void =>
        this.none(pixelQuadMismatch(this.renderPixels().image, quad.map((point) => new PixelPoint(point.x * this.scale(), point.y * this.scale())), color, tolerance ?? PIXEL_TOLERANCE)),
      toMatchReference: (reference: PixelFrame, tolerance?: number): void => this.none(pixelImageMismatch(this.pixelsIn(rect), reference.image, rect, tolerance ?? PIXEL_TOLERANCE)),
    };
  }
  expectElement(selector: string): ScenePixelElementExpectation { return { toBePainted: (): void => this.expectPainted(selector) }; }

  expectPainted(target: string | SceneExpectedBox): void { const rect = this.rectOf(target); this.none(pixelPaintedMismatch(this.pixelsIn(rect), rect)); }

  // Roteiro: uma acao por linha. `size W H`, `frame`, `tap X Y`, `taptext TEXTO`, `tapexact TEXTO`, `hover X Y`, `wheel X Y DX DY`, `type TEXTO`, `advance MS`, `groups` e
  //   expect pixel X Y #cor [tol] | painted #sel | painted X Y W H | color #sel #cor [tol] | color X Y W H #cor [tol] | blank X Y W H | text TEXTO | transforms N
  // Linha vazia e `# ...` nao contam.
  script(name: string, source: string): void { this.action(name, () => { for (const line of source.split("\n")) this.scriptLine(line.trim()); }); }
  number(words: string[], i: number, line: string): number {
    const value = Number(words[i] ?? "");
    return words[i] === undefined || value !== value ? this.fail("roteiro: numero invalido \"" + (words[i] ?? "") + "\" em: " + line) : value;
  }
  scriptLine(line: string): void {
    if (line.length === 0 || line.charAt(0) === "#") return;
    const words = line.split(" ").filter((word) => word.length > 0), verb = words[0] ?? "", rest = line.slice(verb.length).trim(), at = (i: number): number => this.number(words, i, line);
    if (verb === "size") this.page().resize(at(1), at(2));
    else if (verb === "frame" || verb === "groups" || verb === "pixdump") this.page().paint();
    else if (verb === "tap") this.click({ x: at(1), y: at(2) });
    else if (verb === "hover") this.hover({ x: at(1), y: at(2) });
    else if (verb === "wheel") this.scroll({ x: at(1), y: at(2) }, { deltaX: at(3), deltaY: at(4) });
    else if (verb === "type") this.type(rest);
    else if (verb === "advance") this.advanceTime(at(1));
    else if (verb === "taptext" || verb === "tapexact") {
      const line2 = this.page().lines().find((each) => verb === "tapexact" ? each.text === rest : each.text.indexOf(rest) >= 0);
      if (line2 === undefined) return this.fail("roteiro: " + verb + " \"" + rest + "\": nenhum texto igual no quadro; textos: " + this.lastTap + this.textsSaid());
      this.click({ x: line2.x + line2.width / 2, y: line2.y + line2.height / 2 });
      const touch = this.act().touch;
      this.lastTap = "(ultimo toque em " + said(line2.x) + "," + said(line2.y) + ": " + (touch?.currentTarget ?? "") + ") ";
      if (touch === undefined || !touch.handled) this.fail("roteiro: " + verb + " \"" + rest + "\" nao acertou nenhum handler");
    } else if (verb === "expect") this.scriptExpect(words, line);
    else this.fail("roteiro: verbo desconhecido: " + line);
  }
  scriptExpect(words: string[], line: string): void {
    const what = words[1] ?? "", at = (i: number): number => this.number(words, i, line), own = words[2] ?? "", named = own.length > 0 && Number(own) !== Number(own);
    const region = (): string | SceneExpectedBox => named ? own : { x: at(2), y: at(3), width: at(4), height: at(5) };
    if (what === "pixel") this.expectPixelToBeColor(at(2), at(3), words[4] ?? "", words[5] === undefined ? undefined : at(5));
    else if (what === "painted") this.expectPainted(region());
    else if (what === "blank") { const rect = this.rectOf(region()); this.none(pixelBlankMismatch(this.pixelsIn(rect), rect)); }
    else if (what === "color") { const i = named ? 3 : 6; this.expectRegion(region()).toHaveAverageColor(words[i] ?? "", words[i + 1] === undefined ? undefined : at(i + 1)); }
    else if (what === "text") {
      const wanted = line.slice(line.indexOf("text") + 5).trim();
      if (!this.page().lines().some((each) => each.text.indexOf(wanted) >= 0)) this.fail("roteiro: nenhum comando de texto \"" + wanted + "\"; textos: " + this.lastTap + this.textsSaid());
    } else if (what === "transforms") {
      if (this.page().moved() < at(2)) this.fail("roteiro: " + this.page().moved() + " grupos de transform, esperado ao menos " + at(2));
    } else this.fail("roteiro: expect desconhecido: " + line);
  }
}

function pxOf(text: string | undefined): number | undefined { return text === undefined ? undefined : Number(text.replace("px", "")); }
function commandSaid(command: SceneExpectedPaintCommand): string {
  let out: string = command.op;
  if (command.selector !== undefined) out += " " + command.selector;
  if (command.color !== undefined) out += " color=" + command.color;
  if (command.text !== undefined) out += " text=" + command.text;
  if (command.src !== undefined) out += " src=" + command.src;
  if (command.radius !== undefined) out += " radius=" + command.radius;
  if (command.x !== undefined || command.y !== undefined) out += "@" + (command.x ?? "*") + "," + (command.y ?? "*");
  if (command.width !== undefined || command.height !== undefined) out += " " + (command.width ?? "*") + "x" + (command.height ?? "*");
  if (command.uvWidth !== undefined || command.uvHeight !== undefined) out += " uv=" + (command.uvX ?? "*") + "," + (command.uvY ?? "*") + " " + (command.uvWidth ?? "*") + "x" + (command.uvHeight ?? "*");
  return out;
}

export function describeScene(name: string, define: (scene: SceneTestBuilder) => void): void {
  const run = new SceneRun(name);
  define(run);
  run.drop();
}
