// Seletores de atributo, :is/:where/:not, pseudo-classes de estado, lista invalida e @media/@supports
// do pacote css. Puro (sem DOM): o casador recebe `SelectorNode` montado a mao.
import { expect, test } from "bun:test";

Bun.plugin({
  name: "native-string-marker",
  setup(build) {
    build.module("native:string", () => ({ exports: {}, loader: "object" }));
  },
});

const css = await import("./index.ts");
import type { SelectorNode } from "./types";

function node(
  tag: string,
  attributes: Array<[string, string]>,
  extra?: { id?: string; className?: string; stateBits?: number; parent?: SelectorNode },
): SelectorNode {
  return {
    tagName: tag,
    id: extra?.id ?? "",
    className: extra?.className ?? "",
    attributes: attributes.map(([name, value]) => ({ name, value })),
    stateBits: extra?.stateBits,
    parent: extra?.parent,
  };
}

function matches(selector: string, target: SelectorNode): boolean {
  return css.matchesSelector(css.parseSelector(selector), target);
}

test("atributo: existencia e os seis operadores", () => {
  const input = node("input", [["type", "text"], ["data-x", "foo-bar baz"], ["lang", "pt-BR"]]);
  expect(matches("[type]", input)).toBe(true);
  expect(matches("[nada]", input)).toBe(false);
  expect(matches("[type=text]", input)).toBe(true);
  expect(matches('[type="text"]', input)).toBe(true);
  expect(matches("[type=tex]", input)).toBe(false);
  expect(matches("[data-x~=baz]", input)).toBe(true);
  expect(matches("[data-x~=foo]", input)).toBe(false);
  expect(matches("[data-x~='foo-bar']", input)).toBe(true);
  expect(matches("[lang|=pt]", input)).toBe(true);
  expect(matches("[lang|=pt-BR]", input)).toBe(true);
  expect(matches("[lang|=p]", input)).toBe(false);
  expect(matches("[data-x^=foo]", input)).toBe(true);
  expect(matches("[data-x^=bar]", input)).toBe(false);
  expect(matches("[data-x$=baz]", input)).toBe(true);
  expect(matches("[data-x*=bar]", input)).toBe(true);
  expect(matches("[data-x*=zzz]", input)).toBe(false);
});

test("atributo: valor vazio nao casa em ^= $= *= e ~=; flag i e s", () => {
  const a = node("a", [["data-x", "Foo"], ["type", "TEXT"]]);
  expect(matches('[data-x^=""]', a)).toBe(false);
  expect(matches('[data-x$=""]', a)).toBe(false);
  expect(matches('[data-x*=""]', a)).toBe(false);
  expect(matches('[data-x~=""]', a)).toBe(false);
  expect(matches('[data-x=""]', a)).toBe(false);
  // valor e case-sensitive, a menos de flag i
  expect(matches("[data-x=foo]", a)).toBe(false);
  expect(matches("[data-x=foo i]", a)).toBe(true);
  expect(matches('[data-x="foo"i]', a)).toBe(true);
  expect(matches("[data-x^=fo i]", a)).toBe(true);
  expect(matches("[data-x=Foo s]", a)).toBe(true);
  // `type` e case-insensitive por definicao do HTML; a flag s forca sensivel
  expect(matches("[type=text]", a)).toBe(true);
  expect(matches("[type=text s]", a)).toBe(false);
});

test("atributo: nome case-insensitive; sintaxe invalida e invalida", () => {
  const a = node("a", [["data-id", "1"]]);
  expect(matches("[DATA-ID]", a)).toBe(true);
  expect(css.parseSelector("[a=]").valid).toBe(false);
  expect(css.parseSelector("[a==b]").valid).toBe(false);
  expect(css.parseSelector("[a=1]").valid).toBe(false);
  expect(css.parseSelector("[=a]").valid).toBe(false);
  expect(css.parseSelector("[a=b c]").valid).toBe(false);
  expect(css.parseSelector("[a=b x]").valid).toBe(false);
  expect(css.parseSelector("[a='b']").valid).toBe(true);
  expect(css.parseSelector("[a").valid).toBe(false);
});

test("especificidade: atributo vale como classe; :is vale o maior, :where zero, :not o argumento", () => {
  expect(css.parseSelector("a[href]").specificity).toBe(11);
  expect(css.parseSelector(":is(#a, .b)").specificity).toBe(100);
  expect(css.parseSelector(":where(#a, .b)").specificity).toBe(0);
  expect(css.parseSelector("a:where(.x)").specificity).toBe(1);
  expect(css.parseSelector(":not(#a)").specificity).toBe(100);
  expect(css.parseSelector(":not(.a, .b)").specificity).toBe(10);
});

test(":is/:where/:not casam como no navegador", () => {
  const parent = node("ul", [], { className: "list" });
  const li = node("li", [], { className: "a b", parent });
  expect(matches(":is(.a, .z)", li)).toBe(true);
  expect(matches(":is(.y, .z)", li)).toBe(false);
  expect(matches("li:where(.a)", li)).toBe(true);
  expect(matches(":is(.list li)", li)).toBe(true);
  expect(matches(":is(.list > li, p)", li)).toBe(true);
  expect(matches(":not(.a.b)", li)).toBe(false);
  expect(matches(":not(.a.z)", li)).toBe(true);
  expect(matches(":not(:not(.a))", li)).toBe(true);
  expect(matches(":not(.z, .y)", li)).toBe(true);
  expect(matches(":not(.z, .a)", li)).toBe(false);
  expect(matches("li:not([type])", li)).toBe(true);
  // :is() e tolerante: o invalido sai e o resto vale; vazio nunca casa
  expect(matches(":is(.a, ::nope-x, )", li)).toBe(true);
  expect(matches(":is()", li)).toBe(false);
  // :not() e estrito
  expect(css.parseSelector(":not(.a, ::nope-x)").valid).toBe(false);
});

test("lista com seletor invalido derruba a REGRA inteira; pseudo-elemento e valido e nao derruba", () => {
  const s = css.parse(".a, .b:nope { color: red }");
  expect(s.rules.length).toBe(0);
  const t = css.parse(".a, .a::before { color: red }");
  expect(t.rules.length).toBe(1);
  expect(t.rules[0]!.selectors.length).toBe(2);
  const u = css.parse(".a, , .b { color: red } .c { color: blue }");
  expect(u.rules.length).toBe(1);
  expect(css.parse(".a:visited, .b { color: red }").rules.length).toBe(1);
  expect(css.parse(".a:hover, .b:-moz-focusring { color: red }").rules.length).toBe(0);
  // `::before` e a caixa que o elemento faz, nao ele; o `.a` da lista casa
  const rule = t.rules[0]!;
  const el = node("div", [], { className: "a" });
  expect(css.matchesSelector(rule.selectors[0]!, el)).toBe(true);
  expect(css.matchesSelector(rule.selectors[1]!, el)).toBe(false);
});

test("pseudo-classes de estado leem stateBits do no; sem bits nunca casam", () => {
  const H = css.SELECTOR_STATE_HOVER;
  const A = css.SELECTOR_STATE_ACTIVE;
  const F = css.SELECTOR_STATE_FOCUS;
  const FV = css.SELECTOR_STATE_FOCUS_VISIBLE;
  const FW = css.SELECTOR_STATE_FOCUS_WITHIN;
  const D = css.SELECTOR_STATE_DISABLED;
  const E = css.SELECTOR_STATE_ENABLED;
  const C = css.SELECTOR_STATE_CHECKED;
  const P = css.SELECTOR_STATE_PLACEHOLDER_SHOWN;
  const bare = node("button", []);
  const states: Array<[string, number]> = [
    [":hover", H], [":active", A], [":focus", F], [":focus-visible", FV], [":focus-within", FW],
    [":disabled", D], [":enabled", E], [":checked", C], [":placeholder-shown", P],
  ];
  for (const [sel, bit] of states) {
    expect(matches(sel, bare)).toBe(false);
    expect(matches(sel, node("button", [], { stateBits: bit }))).toBe(true);
    expect(matches(sel, node("button", [], { stateBits: 0 }))).toBe(false);
    const other = states.find(([, b]) => b !== bit)![1];
    expect(matches(sel, node("button", [], { stateBits: other }))).toBe(false);
  }
  expect(matches("button:not(:disabled)", node("button", [], { stateBits: 0 }))).toBe(true);
  expect(matches("button:not(:disabled)", node("button", [], { stateBits: D }))).toBe(false);
});

test("stateMask/rightStateMask e attributeNames da folha", () => {
  const sheet = css.parse(".a:hover { color: red } .b:focus .c { color: blue } [data-x] > input[type=text] { color: green }");
  expect(sheet.stateMask).toBe(css.SELECTOR_STATE_HOVER | css.SELECTOR_STATE_FOCUS);
  // :hover no proprio elemento; :focus esta no ancestral de `.c`
  expect(sheet.rightStateMask).toBe(css.SELECTOR_STATE_HOVER);
  expect(sheet.attributeNames.sort()).toEqual(["data-x", "type"]);
  const none = css.parse(".a { color: red }");
  expect(none.stateMask).toBe(0);
  expect(none.attributeNames).toEqual([]);
  expect(none.mediaConditions).toEqual([]);
});

const env = (width: number, height: number, colorScheme = "light") => ({ width, height, colorScheme });

function activeRules(source: string, width: number, height: number, colorScheme = "light"): string[] {
  const sheet = css.parse(source);
  const signature = css.evaluateMediaSignature(sheet.mediaConditions, env(width, height, colorScheme));
  return sheet.rules
    .filter((rule) => css.mediaSignatureActive(signature, rule.mediaId))
    .map((rule) => rule.selectors[0]!.text);
}

test("@media: min/max-width, intervalo, and, virgula, not", () => {
  const source = `
    .always { color: red }
    @media (min-width: 600px) { .wide { color: red } }
    @media (max-width: 599.98px) { .narrow { color: red } }
    @media (width >= 600px) and (width < 900px) { .mid { color: red } }
    @media (400px <= width <= 700px) { .range { color: red } }
    @media (max-width: 300px), (min-width: 1000px) { .either { color: red } }
    @media not (min-width: 600px) { .notwide { color: red } }
    @media screen and (min-height: 700px) { .tall { color: red } }
    @media print { .print { color: red } }
    @media not print { .notprint { color: red } }
    @media (orientation: landscape) { .land { color: red } }
    @media (orientation: portrait) { .port { color: red } }
    @media (prefers-color-scheme: dark) { .dark { color: red } }
    @media (min-width: 40em) { .em { color: red } }
  `;
  expect(activeRules(source, 800, 600)).toEqual([".always", ".wide", ".mid", ".notprint", ".land", ".em"]);
  expect(activeRules(source, 500, 800)).toEqual([".always", ".narrow", ".range", ".notwide", ".tall", ".notprint", ".port"]);
  expect(activeRules(source, 1200, 700)).toEqual([".always", ".wide", ".either", ".tall", ".notprint", ".land", ".em"]);
  expect(activeRules(source, 800, 600, "dark")).toContain(".dark");
  // 40em = 640px: borda
  expect(activeRules("@media (min-width: 40em) { .e { color: red } }", 640, 100)).toEqual([".e"]);
  expect(activeRules("@media (min-width: 40em) { .e { color: red } }", 639, 100)).toEqual([]);
});

test("@media: aninhado, recurso desconhecido, consulta malformada, ordem de origem preservada", () => {
  const source = `
    .a { color: red }
    @media (min-width: 500px) { .b { color: red } @media (max-width: 900px) { .c { color: red } } }
    .d { color: red }
    @media (hover: hover) { .h { color: red } }
    @media not (hover: hover) { .nh { color: red } }
    @media (min-width: ) { .bad { color: red } }
    @media (color) or (min-width: 100px) { .or { color: red } }
  `;
  expect(activeRules(source, 700, 500)).toEqual([".a", ".b", ".c", ".d", ".or"]);
  expect(activeRules(source, 1000, 500)).toEqual([".a", ".b", ".d", ".or"]);
  expect(activeRules(source, 50, 500)).toEqual([".a", ".d"]);
  const sheet = css.parse(source);
  expect(sheet.rules.map((r) => r.order)).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
});

test("regras-at desconhecidas e sem bloco sao descartadas sem quebrar o resto", () => {
  const sheet = css.parse(`
    @charset "utf-8";
    @import url("x.css");
    .a { color: red }
    @keyframes spin { from { opacity: 0 } to { opacity: 1 } }
    @layer base { .zz { color: blue } }
    @container (min-width: 10px) { .cc { color: blue } }
    @font-face { font-family: X; src: url(x.ttf) }
    .b { color: red }
  `);
  expect(sheet.rules.map((r) => r.selectors[0]!.text)).toEqual([".a", ".zz", ".b"]);
});

test("@supports avaliado no parse", () => {
  const sheet = css.parse(`
    @supports (display: flex) { .yes { color: red } }
    @supports (nao-existe-xyz: 1) { .no { color: red } }
    @supports not (nao-existe-xyz: 1) { .notno { color: red } }
    @supports (display: flex) and (color: red) { .and { color: red } }
    @supports (nao-existe-xyz: 1) or (color: red) { .or { color: red } }
    @supports selector(.a > .b) { .sel { color: red } }
    @supports selector(:nope) { .selbad { color: red } }
    @supports unknown-fn(x) { .fn { color: red } }
  `);
  expect(sheet.rules.map((r) => r.selectors[0]!.text)).toEqual([".yes", ".notno", ".and", ".or", ".sel"]);
});
