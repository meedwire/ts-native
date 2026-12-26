// CSS Transitions 1 / Animations 1: atalhos -> longhands e `@keyframes`. Puro (sem DOM).
import { expect, test } from "bun:test";

Bun.plugin({
  name: "native-string-marker",
  setup(build) {
    build.module("native:string", () => ({ exports: {}, loader: "object" }));
  },
});

const css = await import("./index.ts");

function declared(source: string): Record<string, string> {
  const sheet = css.parse(source);
  const rule = sheet.rules[0];
  const out: Record<string, string> = {};
  for (const d of css.parseDeclarationBlock(rule?.body ?? "")) out[d.property] = d.rawValue;
  return out;
}

test("transition: lista, all, none e atraso", () => {
  const d = declared(".a { transition: opacity 0.3s ease-in 0.1s, transform 200ms cubic-bezier(0.1, 0.2, 0.3, 0.4) }");
  expect(d["transition-property"]).toBe("opacity, transform");
  expect(d["transition-duration"]).toBe("0.3s, 200ms");
  expect(d["transition-delay"]).toBe("0.1s, 0s");
  expect(d["transition-timing-function"]).toBe("ease-in, cubic-bezier(0.1, 0.2, 0.3, 0.4)");
  const all = declared(".a { transition: all 1s }");
  expect(all["transition-property"]).toBe("all");
  expect(all["transition-timing-function"]).toBe("ease");
  const none = declared(".a { transition: none }");
  expect(none["transition-property"]).toBe("none");
  expect(none["transition-duration"]).toBe("0s");
});

test("longhand escrito depois do atalho vence", () => {
  const d = declared(".a { transition: opacity 1s; transition-duration: 2s }");
  expect(d["transition-duration"]).toBe("2s");
  expect(d["transition-property"]).toBe("opacity");
});

test("animation: atalho completo", () => {
  const d = declared(".a { animation: spin 2s steps(4, end) 0.5s infinite alternate-reverse both paused }");
  expect(d["animation-name"]).toBe("spin");
  expect(d["animation-duration"]).toBe("2s");
  expect(d["animation-delay"]).toBe("0.5s");
  expect(d["animation-timing-function"]).toBe("steps(4, end)");
  expect(d["animation-iteration-count"]).toBe("infinite");
  expect(d["animation-direction"]).toBe("alternate-reverse");
  expect(d["animation-fill-mode"]).toBe("both");
  expect(d["animation-play-state"]).toBe("paused");
});

test("animation: ordem livre, varias camadas e none", () => {
  const d = declared(".a { animation: 3 forwards 1s fade, 2s grow }");
  expect(d["animation-name"]).toBe("fade, grow");
  expect(d["animation-duration"]).toBe("1s, 2s");
  expect(d["animation-iteration-count"]).toBe("3, 1");
  expect(d["animation-fill-mode"]).toBe("forwards, none");
  expect(declared(".a { animation: none }")["animation-name"]).toBe("none");
});

test("@keyframes: from/to, percentuais, lista de seletores e easing do bloco", () => {
  const sheet = css.parse(`
    @keyframes k { from { opacity: 0 } 25%, 75% { opacity: 0.5; animation-timing-function: linear } to { opacity: 1; margin: 4px } }
    .a { width: 1px }
  `);
  expect(sheet.rules.length).toBe(1);
  expect(sheet.keyframes.length).toBe(1);
  const k = sheet.keyframes[0];
  expect(k?.name).toBe("k");
  expect((k?.stops ?? []).map((s) => s.offset)).toEqual([0, 0.25, 0.75, 1]);
  expect(k?.stops[1]?.timing).toBe("linear");
  expect(k?.stops[3]?.declarations.map((d) => d.property)).toContain("margin");
});

test("@keyframes: seletor invalido derruba o bloco", () => {
  const sheet = css.parse("@keyframes k { from { opacity: 0 } 120% { opacity: 1 } foo { opacity: 1 } to { opacity: 1 } }");
  expect((sheet.keyframes[0]?.stops ?? []).map((s) => s.offset)).toEqual([0, 1]);
});

test("@media (prefers-reduced-motion): contexto booleano, reduce e no-preference", () => {
  const sheet = css.parse(`
    .a { color: red }
    @media (prefers-reduced-motion: reduce) { .a { color: blue } }
    @media (prefers-reduced-motion: no-preference) { .a { color: green } }
    @media (prefers-reduced-motion) { .a { color: black } }
  `);
  const active = (reducedMotion: string): string => css.evaluateMediaSignature(sheet.mediaConditions, { width: 100, height: 100, colorScheme: "light", reducedMotion });
  expect(active("reduce")).toBe("101");
  expect(active("no-preference")).toBe("010");
});

test("a general word stays the word of the shorthand: no longhand is made up", () => {
  for (const word of ["inherit", "unset", "initial"]) for (const name of ["transition", "animation"]) expect(declared(`.a { ${name}: ${word} }`)).toEqual({ [name]: word });
});
