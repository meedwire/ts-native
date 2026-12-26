// Interpolacao de valores CSS: puro (texto -> texto).
import { expect, test } from "bun:test";

Bun.plugin({
  name: "native-string-marker",
  setup(build) {
    build.module("native:string", () => ({ exports: {}, loader: "object" }));
    build.module("native:map", () => ({ exports: { Map }, loader: "object" }));
  },
});

const values = await import("./motion-values");
const lerp = values.ntuiWebMotionInterpolate;

test("numero: opacity com clamp e z-index inteiro", () => {
  expect(lerp("opacity", "0", "1", 0.25, "")).toBe("0.25");
  expect(lerp("opacity", "1", "0", 0.5, "")).toBe("0.5");
  expect(lerp("opacity", "0", "1", 1.4, "")).toBe("1");
  expect(lerp("opacity", "0", "1", -0.4, "")).toBe("0");
  expect(lerp("z-index", "0", "10", 0.26, "")).toBe("3");
});

test("comprimento: mesma unidade, zero sem unidade, % e incompativeis", () => {
  expect(lerp("width", "100px", "200px", 0.5, "")).toBe("150px");
  expect(lerp("width", "0", "200px", 0.25, "")).toBe("50px");
  expect(lerp("width", "10%", "50%", 0.5, "")).toBe("30%");
  // px <-> %: discreto (sem calc)
  expect(lerp("width", "10px", "50%", 0.4, "")).toBe("10px");
  expect(lerp("width", "10px", "50%", 0.6, "")).toBe("50%");
  // auto: discreto
  expect(lerp("width", "auto", "50px", 0.4, "")).toBe("auto");
  expect(lerp("width", "auto", "50px", 0.5, "")).toBe("50px");
  // easing com overshoot nao deixa largura negativa
  expect(lerp("width", "10px", "20px", -3, "")).toBe("0");
  expect(lerp("margin-left", "10px", "20px", -3, "")).toBe("-20px");
});

test("cor: sRGB com alfa pre-multiplicado", () => {
  expect(lerp("background-color", "#000000", "#ffffff", 0.5, "")).toBe("rgba(128, 128, 128, 1)");
  expect(lerp("color", "rgb(255, 0, 0)", "rgb(0, 0, 255)", 0.25, "")).toBe("rgba(191, 0, 64, 1)");
  // transparent -> vermelho opaco: premultiplicado mantem o vermelho (nao escurece para cinza)
  expect(lerp("background-color", "transparent", "#ff0000", 0.5, "")).toBe("rgba(255, 0, 0, 0.5)");
  expect(lerp("background-color", "rgba(0, 0, 0, 0)", "rgba(0, 0, 0, 0)", 0.5, "")).toBe("rgba(0, 0, 0, 0)");
  expect(lerp("color", "currentcolor", "#ffffff", 0, "#000000")).toBe("rgba(0, 0, 0, 1)");
});

test("transform: funcao a funcao", () => {
  expect(lerp("transform", "translateX(0px)", "translateX(100px)", 0.5, "")).toBe("translate(50px, 0px)");
  expect(lerp("transform", "rotate(0deg)", "rotate(90deg)", 0.5, "")).toBe("rotate(45deg)");
  expect(lerp("transform", "scale(1)", "scale(2)", 0.25, "")).toBe("scale(1.25, 1.25)");
  expect(lerp("transform", "translate(10px, 0px) rotate(0deg)", "translate(20px, 10px) rotate(180deg)", 0.5, "")).toBe("translate(15px, 5px) rotate(90deg)");
  // none <-> lista: identidade da lista
  expect(lerp("transform", "none", "rotate(90deg)", 0.5, "")).toBe("rotate(45deg)");
  expect(lerp("transform", "scale(3)", "none", 0.5, "")).toBe("scale(2, 2)");
  expect(lerp("transform", "none", "none", 0.5, "")).toBe("none");
  // unidades de translate incompativeis: discreto
  expect(lerp("transform", "translateX(10px)", "translateX(50%)", 0.4, "")).toBe("translateX(10px)");
  // angulo em rad/turn
  expect(lerp("transform", "rotate(0turn)", "rotate(0.5turn)", 0.5, "")).toBe("rotate(90deg)");
});

test("transform: listas incompativeis caem na decomposicao de matriz", () => {
  const mid = lerp("transform", "rotate(0deg)", "translate(100px, 0px)", 0.5, "");
  expect(mid.startsWith("matrix(")).toBe(true);
  const nums = mid.slice(7, mid.length - 1).split(",").map((s) => Number(s.trim()));
  // translacao a meio caminho, rotacao 0
  expect(nums[4]).toBeCloseTo(50, 3);
  expect(nums[0]).toBeCloseTo(1, 3);
  const rot = lerp("transform", "rotate(0deg) scale(1)", "rotate(90deg)", 1, "");
  const r = rot.slice(7, rot.length - 1).split(",").map((s) => Number(s.trim()));
  expect(r[1]).toBeCloseTo(1, 3);
  expect(r[2]).toBeCloseTo(-1, 3);
});

test("border-radius e transform-origin: lista de comprimentos", () => {
  expect(lerp("border-top-left-radius", "0px", "20px", 0.5, "")).toBe("10px");
  expect(lerp("border-top-left-radius", "0px 10px", "20px 30px", 0.5, "")).toBe("10px 20px");
  expect(lerp("transform-origin", "0% 0%", "100% 50%", 0.5, "")).toBe("50% 25%");
});

test("box-shadow: camadas, none e inset", () => {
  expect(lerp("box-shadow", "none", "0px 10px 20px 0px rgba(0, 0, 0, 0.4)", 0.5, "")).toBe("0px 5px 10px 0px rgba(0, 0, 0, 0.2)");
  expect(lerp("box-shadow", "0px 0px 0px 0px #000000", "0px 8px 16px 4px #000000", 0.5, "")).toBe("0px 4px 8px 2px rgba(0, 0, 0, 1)");
  // inset <-> normal: discreto
  expect(lerp("box-shadow", "0px 0px 4px #000000", "inset 0px 0px 4px #000000", 0.2, "")).toBe("0px 0px 4px #000000");
});

test("atalhos e lados", () => {
  expect(values.ntuiWebMotionLonghandsOf("margin")).toEqual(["margin-top", "margin-right", "margin-bottom", "margin-left"]);
  expect(values.ntuiWebMotionKindOf("transition")).toBe(values.NTUI_WEB_MOTION_KIND_NONE);
});
