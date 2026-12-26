// Easing (CSS Easing 1) e modelo de tempo (CSS Animations 1 §4): puro, sem estilo nem elemento.
import { expect, test } from "bun:test";
import {
  ntuiWebMotionEase, ntuiWebMotionEaseText, ntuiWebMotionParseEasing, ntuiWebMotionParseTime, ntuiWebMotionSample, ntuiWebMotionSampleOut,
} from "./motion-timing";

function near(value: number, want: number, tolerance: number = 1e-4): void {
  expect(Math.abs(value - want)).toBeLessThan(tolerance);
}

test("linear e cubic-bezier nomeados: pontos de controle conhecidos", () => {
  near(ntuiWebMotionEaseText("linear", 0.37), 0.37);
  // ease: cubic-bezier(.25,.1,.25,1) -> valores medidos no Chrome (getComputedStyle em t = 0.25/0.5/0.75 de uma transicao de 0..1)
  near(ntuiWebMotionEaseText("ease", 0.25), 0.4095, 2e-3);
  near(ntuiWebMotionEaseText("ease", 0.5), 0.8024, 2e-3);
  near(ntuiWebMotionEaseText("ease", 0.75), 0.9604, 2e-3);
  near(ntuiWebMotionEaseText("ease-in", 0.5), 0.3153, 2e-3);
  near(ntuiWebMotionEaseText("ease-out", 0.5), 0.6847, 2e-3);
  near(ntuiWebMotionEaseText("ease-in-out", 0.5), 0.5, 1e-4);
  for (const name of ["ease", "ease-in", "ease-out", "ease-in-out", "linear"]) {
    near(ntuiWebMotionEaseText(name, 0), 0);
    near(ntuiWebMotionEaseText(name, 1), 1);
  }
});

test("cubic-bezier com overshoot e valor invalido", () => {
  const e = ntuiWebMotionParseEasing("cubic-bezier(0.5, 1.6, 0.5, 1)");
  expect(e).toBeDefined();
  expect(ntuiWebMotionEase(e!, 0.5)).toBeGreaterThan(1);
  expect(ntuiWebMotionParseEasing("cubic-bezier(1.5, 0, 0.5, 1)")).toBeUndefined();
  expect(ntuiWebMotionParseEasing("cubic-bezier(0, 0, 1)")).toBeUndefined();
  expect(ntuiWebMotionParseEasing("bounce")).toBeUndefined();
});

test("steps: jump-end, jump-start, jump-none, jump-both", () => {
  const end = ntuiWebMotionParseEasing("steps(4, jump-end)")!;
  expect([0, 0.24, 0.25, 0.49, 0.5, 0.99, 1].map((x) => ntuiWebMotionEase(end, x))).toEqual([0, 0, 0.25, 0.25, 0.5, 0.75, 1]);
  const start = ntuiWebMotionParseEasing("steps(4, start)")!;
  expect([0, 0.24, 0.25, 1].map((x) => ntuiWebMotionEase(start, x))).toEqual([0.25, 0.25, 0.5, 1]);
  const none = ntuiWebMotionParseEasing("steps(3, jump-none)")!;
  expect([0, 0.4, 0.5, 0.99, 1].map((x) => ntuiWebMotionEase(none, x))).toEqual([0, 0.5, 0.5, 1, 1]);
  const both = ntuiWebMotionParseEasing("steps(2, jump-both)")!;
  near(ntuiWebMotionEase(both, 0), 1 / 3);
  near(ntuiWebMotionEase(both, 0.5), 2 / 3);
  near(ntuiWebMotionEase(both, 1), 1);
  expect(ntuiWebMotionEase(ntuiWebMotionParseEasing("step-end")!, 0.99)).toBe(0);
  expect(ntuiWebMotionEase(ntuiWebMotionParseEasing("step-start")!, 0.01)).toBe(1);
  expect(ntuiWebMotionParseEasing("steps(0)")).toBeUndefined();
  expect(ntuiWebMotionParseEasing("steps(1, jump-none)")).toBeUndefined();
});

test("linear(): pontos com e sem posicao", () => {
  const e = ntuiWebMotionParseEasing("linear(0, 0.25 25%, 1)")!;
  near(ntuiWebMotionEase(e, 0), 0);
  near(ntuiWebMotionEase(e, 0.25), 0.25);
  near(ntuiWebMotionEase(e, 0.625), 0.625);
  near(ntuiWebMotionEase(e, 1), 1);
});

test("tempo: atraso, duracao e fases", () => {
  expect(ntuiWebMotionParseTime("0.3s")).toBeCloseTo(300, 6);
  expect(ntuiWebMotionParseTime("250ms")).toBe(250);
  expect(Number.isNaN(ntuiWebMotionParseTime("fast"))).toBe(true);
  // duration 1000, delay 200, 1 iteracao, sem preenchimento
  ntuiWebMotionSample(100, 1000, 200, 1, 0, 0);
  expect([ntuiWebMotionSampleOut[0], ntuiWebMotionSampleOut[2]]).toEqual([0, -1]);
  ntuiWebMotionSample(700, 1000, 200, 1, 0, 0);
  expect(ntuiWebMotionSampleOut[0]).toBe(1);
  near(ntuiWebMotionSampleOut[2] as number, 0.5);
  ntuiWebMotionSample(1200, 1000, 200, 1, 0, 0);
  expect([ntuiWebMotionSampleOut[0], ntuiWebMotionSampleOut[2]]).toEqual([2, -1]);
});

test("tempo: fill-mode backwards/forwards/both", () => {
  ntuiWebMotionSample(0, 1000, 500, 1, 0, 2);
  expect(ntuiWebMotionSampleOut[2]).toBe(0);
  ntuiWebMotionSample(0, 1000, 500, 1, 0, 3);
  expect(ntuiWebMotionSampleOut[2]).toBe(0);
  ntuiWebMotionSample(0, 1000, 500, 1, 0, 1);
  expect(ntuiWebMotionSampleOut[2]).toBe(-1);
  ntuiWebMotionSample(5000, 1000, 500, 1, 0, 1);
  expect(ntuiWebMotionSampleOut[2]).toBe(1);
  ntuiWebMotionSample(5000, 1000, 500, 1, 0, 2);
  expect(ntuiWebMotionSampleOut[2]).toBe(-1);
});

test("tempo: iteracoes e direcoes", () => {
  // 2.5 iteracoes
  ntuiWebMotionSample(1500, 1000, 0, 2.5, 0, 0);
  expect([ntuiWebMotionSampleOut[1]]).toEqual([1]);
  near(ntuiWebMotionSampleOut[2] as number, 0.5);
  ntuiWebMotionSample(2450, 1000, 0, 2.5, 0, 0);
  expect(ntuiWebMotionSampleOut[0]).toBe(1);
  ntuiWebMotionSample(2750, 1000, 0, 2.5, 0, 0);
  expect(ntuiWebMotionSampleOut[0]).toBe(2);
  ntuiWebMotionSample(2500, 1000, 0, 2.5, 0, 1);
  expect(ntuiWebMotionSampleOut[1]).toBe(2);
  near(ntuiWebMotionSampleOut[2] as number, 0.5);
  // alternate: iteracao 1 (impar) corre ao contrario
  ntuiWebMotionSample(1250, 1000, 0, 4, 2, 0);
  near(ntuiWebMotionSampleOut[2] as number, 0.75);
  ntuiWebMotionSample(250, 1000, 0, 4, 2, 0);
  near(ntuiWebMotionSampleOut[2] as number, 0.25);
  // alternate-reverse: iteracao 0 ao contrario
  ntuiWebMotionSample(250, 1000, 0, 4, 3, 0);
  near(ntuiWebMotionSampleOut[2] as number, 0.75);
  // reverse
  ntuiWebMotionSample(250, 1000, 0, 1, 1, 0);
  near(ntuiWebMotionSampleOut[2] as number, 0.75);
  // infinite nunca termina
  ntuiWebMotionSample(9_999_000 + 250, 1000, 0, -1, 0, 0);
  expect(ntuiWebMotionSampleOut[0]).toBe(1);
  near(ntuiWebMotionSampleOut[2] as number, 0.25, 1e-3);
});

test("tempo: fim com forwards em direcao alternate e duracao zero", () => {
  // 2 iteracoes alternate: a ultima (iteracao 1, impar) termina em 0
  ntuiWebMotionSample(9000, 1000, 0, 2, 2, 1);
  expect(ntuiWebMotionSampleOut[2]).toBe(0);
  // 3 iteracoes alternate: termina em 1
  ntuiWebMotionSample(9000, 1000, 0, 3, 2, 1);
  expect(ntuiWebMotionSampleOut[2]).toBe(1);
  // 1.5 iteracoes: termina em 0.5 da 2a
  ntuiWebMotionSample(9000, 1000, 0, 1.5, 0, 1);
  near(ntuiWebMotionSampleOut[2] as number, 0.5);
  // duracao zero com forwards: valor final no instante do atraso
  ntuiWebMotionSample(0, 0, 0, 1, 0, 1);
  expect(ntuiWebMotionSampleOut[2]).toBe(1);
  ntuiWebMotionSample(0, 0, 0, 1, 0, 0);
  expect(ntuiWebMotionSampleOut[2]).toBe(-1);
});
