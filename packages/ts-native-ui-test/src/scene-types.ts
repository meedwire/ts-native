// O que um teste de cena pode dizer de uma pagina e perguntar a ela. Quem faz: `scene.ts` sobre `scene-page.ts`.
import type { UINode } from "@meedwire/ts-native-ui";
import type { AppFontBake } from "@meedwire/ts-native-ui-engine/text/app-font-types";
import type { PixelFrame, PixelPoint } from "./scene-pixels.ts";

// `flags` de um `drawImage`: a imagem pronta, ou o lugar dela enquanto nao chega.
export const SCENE_IMAGE_FLAG_RESOLVED = 1;
export const SCENE_IMAGE_FLAG_PLACEHOLDER = 2;

export interface SceneViewport {
  width: number;
  height: number;
  density?: number;
}

export type SceneTestPlatform = "android" | "macos";
export type SceneTestBackend = "software-reference" | "logical" | "packed";
export type SceneTestColorScheme = "light" | "dark";
// "scratch" (padrao): cada revisao recria a cena do zero. Enxerga layout e paint
// corretos, mas NUNCA passa por patch, reuso ou relayout — bug que mora no caminho
// incremental e invisivel aqui. "incremental": cena, buffer e indice persistem
// entre acoes, e cada acao avanca um quadro pela mesma regra do host Android.
export type SceneTestRenderMode = "scratch" | "incremental";

export interface SceneTestEnvironment {
  platform?: SceneTestPlatform;
  viewport?: SceneViewport;
  colorScheme?: SceneTestColorScheme;
  locale?: string;
  fontScale?: number;
  backend?: SceneTestBackend;
  inset?: number;
  tolerance?: number;
  renderMode?: SceneTestRenderMode;
}

// Fonte propria da cena: `path` e o `src: url(...)` do `@font-face` do CSS da cena e `bake` os dados do TTF assados em
// compilacao (scripts/generate/ui-font-bake.ts / provider). Sem `scene.fonts`, um `@font-face` da cena nao vira face (cai na proxima familia).
export interface SceneTestFontEntry {
  path: string;
  bake: AppFontBake;
}
export type SceneTestFonts = SceneTestFontEntry[];

export interface SceneTestImageAsset {
  kind: "image";
  width: number;
  height: number;
  fill: string;
  // Quando presente, a textura e marcada como FALHA com este motivo em vez de
  // decodificada. E o unico jeito de exercitar `onError` sem rede.
  failure?: string;
}

export interface SceneTestFixtureApi {
  image(options: { width: number; height: number; fill: string }): SceneTestImageAsset;
  brokenImage(options: { reason: string }): SceneTestImageAsset;
}

export interface SceneExpectedBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface SceneExpectedTextRun {
  text: string;
  x?: number;
  y?: number;
  height?: number;
  color?: string;
  fontSize?: number;
  boxWidth?: number;
  textAlign?: string;
  fontFamily?: string;
  fontWeight?: number;
  fontStyle?: string;
}

export interface SceneExpectedTextLine {
  text: string;
  x?: number;
  y?: number;
  height?: number;
  runs?: SceneExpectedTextRun[];
}

export type SceneExpectedPaintOp =
  | "drawRect"
  | "drawRoundedRect"
  | "drawText"
  | "drawImage"
  | "clipPushRect"
  | "clipPushRRect"
  | "clipPop";

export interface SceneExpectedPaintCommand {
  op: SceneExpectedPaintOp;
  selector?: string;
  color?: string;
  radius?: number;
  text?: string;
  src?: string;
  // CAIXA do comando. Sem isto `expectPaint` so sabia dizer "existe um retangulo
  // desta cor" — uma barra de rolagem pintada no lugar errado passava batido, e a
  // assercao de clip era vacua (qualquer clipPushRect satisfazia). Opcionais: quem
  // nao declara continua casando so por cor/op, como antes.
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  // RETANGULO DE ORIGEM de um drawImage, normalizado. E o unico jeito de
  // distinguir `object-fit: fill` de `cover`: os dois cobrem a caixa inteira e
  // so diferem no RECORTE da textura. Sem isto a assercao de `cover` era vacua.
  uvX?: number;
  uvY?: number;
  uvWidth?: number;
  uvHeight?: number;
  // 0 = vizinho mais proximo (`image-rendering: pixelated`), 1 = linear.
  sampler?: number;
  // Flags do DRAW_IMAGE. Distinguir textura RESOLVIDA de ESPACO RESERVADO so e
  // possivel por aqui: os dois cobrem a mesma caixa com o mesmo UV, entao uma
  // cena que so afirma geometria passa mesmo com a imagem nunca tendo chegado.
  flags?: number;
}

export interface SceneScrollTarget {
  deltaX?: number;
  deltaY?: number;
}

export interface SceneExpectedPerformanceBudget {
  // Numero de elementos no snapshot de layout. Orcamento deterministico.
  layoutElements?: number;
  drawCalls?: number;
  // Quantas imagens foram mandadas para a GPU desde que a pagina abriu.
  pictureUploads?: number;
}

// O que a acao custou ao motor, no maximo.
export interface SceneExpectedWork {
  // Nos da arvore escritos de novo.
  written?: number;
  // Caixas cujo conteudo foi arrumado de novo.
  arranged?: number;
}

export interface SceneExpectedComputedStyle {
  display?: string;
  width?: number;
  height?: number;
  padding?: number;
  gap?: number;
  borderRadius?: number;
  backgroundColor?: string;
  color?: string;
  fontSize?: number;
  lineHeight?: number;
}

export interface SceneExpectedComputedStyleText {
  display?: string;
  width?: string;
  height?: string;
  padding?: string;
  gap?: string;
  borderRadius?: string;
  "border-radius"?: string;
  backgroundColor?: string;
  "background-color"?: string;
  color?: string;
  fontSize?: string;
  "font-size"?: string;
  "line-height"?: string;
}

export interface SceneExpectedDispatch {
  handled?: boolean;
  handler?: "onClick" | "onPress" | "onScroll" | "";
  target?: string;
  currentTarget?: string;
  scrollKey?: string;
  scrollLeft?: number;
  scrollTop?: number;
}

export interface SceneExpectedTransaction {
  contentRevisionDelta?: number;
}

export interface SceneComputedStyleExpectation {
  toMatch(expected: SceneExpectedComputedStyle): void;
  toMatchText(expected: SceneExpectedComputedStyleText): void;
}

export interface SceneLayoutExpectation {
  toMatchBox(expected: SceneExpectedBox): void;
}

export interface SceneTextExpectation {
  toHaveLines(expected: SceneExpectedTextLine[]): void;
}

export interface ScenePaintExpectation {
  toContainCommands(expected: SceneExpectedPaintCommand[]): void;
  // AUSENCIA. Ha contratos que so se expressam pelo que NAO e desenhado —
  // `scrollbar-width: none` e o caso canonico: o certo e nao sair comando nenhum.
  // Sem isto, "a barra sumiu" nao era gateavel e so dava para conferir de olho.
  notToContainCommands(unexpected: SceneExpectedPaintCommand[]): void;
}

export interface SceneHitExpectation {
  toBe(selector: string | null): void;
}

export interface ScenePerformanceExpectation {
  toRespect(expected: SceneExpectedPerformanceBudget): void;
}

export interface SceneDispatchExpectation {
  toMatch(expected: SceneExpectedDispatch): void;
}

export interface SceneTransactionExpectation {
  toMatch(expected: SceneExpectedTransaction): void;
}

// O quadro de agora contra a mesma pagina montada do zero.
export interface SceneExpectedFrame {
  parity?: boolean;
}

export interface SceneFrameExpectation {
  toMatch(expected: SceneExpectedFrame): void;
}

export interface SceneFailureExpectation {
  toContain(expected: string[]): void;
}

export type SceneFingerStep = "down" | "move" | "up" | "cancel";
export interface SceneActionContext {
  expectFrame(): SceneFrameExpectation;
  expectFrameToMatch(expected: SceneExpectedFrame): void;
  click(target: string | { x: number; y: number }): void;
  // Ponteiro SEM botao sobre o alvo (`:hover`), pelo mesmo caminho do host (fase 4 de
  // `ntui_handle_touch`). `pointerLeave` = saiu da janela; `press`/`release` = botao
  // (`:active`).
  hover(target: string | { x: number; y: number }): void;
  pointerLeave(): void;
  press(target: string | { x: number; y: number }): void;
  release(): void;
  // Aperta em `from`, anda ate `to` e solta: arrasta, ou escolhe texto num campo.
  drag(from: string | { x: number; y: number }, to: { x: number; y: number }): void;
  // Um dedo da tela de toque, como o host manda: `id` separa dois dedos. `drag`/`press` sao o mouse.
  finger(what: SceneFingerStep, target: string | { x: number; y: number }, id?: number): void;
  // Avanca o relogio de animacao (CSS Transitions/Animations) em `ms` e refaz o quadro: o unico relogio da cena e este.
  advanceTime(ms: number): void;
  type(text: string): void;
  paste(text: string): void;
  undo(): void;
  // The person, or the hour, changes `prefers-color-scheme`.
  colorScheme(scheme: SceneTestColorScheme): void;
  key(keyCode: number): void;
  keyWithModifiers(keyCode: number, modifiers: number): void;
  scroll(target: string | { x: number; y: number }, delta: SceneScrollTarget): void;
  expectWorkToRespect(expected: SceneExpectedWork): void;
  expectDispatch(): SceneDispatchExpectation;
  expectDispatchToMatch(expected: SceneExpectedDispatch): void;
  expectTransaction(): SceneTransactionExpectation;
  expectTransactionToMatch(expected: SceneExpectedTransaction): void;
  expectComputedStyle(selector: string): SceneComputedStyleExpectation;
  expectComputedStyleToMatch(selector: string, expected: SceneExpectedComputedStyle): void;
  expectComputedStyleTextToMatch(selector: string, expected: SceneExpectedComputedStyleText): void;
  expectLayout(selector: string): SceneLayoutExpectation;
  expectLayoutToMatchBox(selector: string, expected: SceneExpectedBox): void;
  // O ultimo endereco que um `<a>` abriu fora do app; "" = nenhum.
  expectOpenedLink(address: string): void;
  expectText(selector: string): SceneTextExpectation;
  expectTextToHaveLines(selector: string, expected: SceneExpectedTextLine[]): void;
  expectPaint(): ScenePaintExpectation;
  expectPaintToContainCommands(expected: SceneExpectedPaintCommand[]): void;
  expectHitTest(point: { x: number; y: number }): SceneHitExpectation;
  expectHitTestToBe(point: { x: number; y: number }, selector: string | null): void;
  expectPerformance(): ScenePerformanceExpectation;
  expectPerformanceToRespect(expected: SceneExpectedPerformanceBudget): void;
  // Pixel (scene-pixels.ts): o quadro que a janela mostraria, sem janela.
  renderPixels(): PixelFrame;
  // Roteiro de linhas: ver o bloco "Roteiro" de scene-api.ts e SCENE_TEST_API.md.
  script(name: string, source: string): void;
  // Se alguma transicao ou animacao esta correndo.
  expectMoving(moving: boolean): void;
  expectPixel(x: number, y: number): ScenePixelExpectation;
  expectPixelToBeColor(x: number, y: number, color: string, tolerance?: number): void;
  expectRegion(target: string | SceneExpectedBox): ScenePixelRegionExpectation;
  expectElement(selector: string): ScenePixelElementExpectation;
}

// Fora de uma acao vale o mesmo que dentro: a pagina da cena e uma so.
export interface SceneTestBuilder extends SceneActionContext {
  env(environment: SceneTestEnvironment): void;
  fonts(fonts: SceneTestFonts): void;
  assets(assets: Record<string, SceneTestImageAsset>): void;
  html(markup: string): void;
  css(source: string): void;
  root(factory: () => UINode): void;
  action(name: string, run: (action: SceneActionContext) => void): void;
  // Uma falha que a cena tem que dar: `run` descreve outra cena, com o mesmo preparo desta.
  expectFailure(name: string, run: (scene: SceneTestBuilder) => void): SceneFailureExpectation;
  expectFailureToContain(name: string, run: (scene: SceneTestBuilder) => void, expected: string[]): void;
}
export interface ScenePixelExpectation {
  toBeColor(color: string, tolerance?: number): void;
}

export interface ScenePixelRegionExpectation {
  toHaveAverageColor(color: string, tolerance?: number): void;
  // gradiente linear de `from` a `to` ao longo de "x" ou "y"
  toHaveGradient(from: string, to: string, axis: string, tolerance?: number): void;
  // a caixa ocupa o quadrilatero `quad` (4 cantos, px logicos) na cor `color`
  toBeTransformedBox(quad: PixelPoint[], color: string, tolerance?: number): void;
  // a regiao e igual a mesma regiao de `reference` (outro `renderPixels`, ex.: outra plataforma)
  toMatchReference(reference: PixelFrame, tolerance?: number): void;
}

export interface ScenePixelElementExpectation {
  // ha ao menos um pixel diferente do fundo do host dentro da caixa do elemento
  toBePainted(): void;
}
