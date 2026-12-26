// Regressão: o caminho DINÂMICO de truthiness (emitTruthyValueFlag) comparava o
// payload destaggeado contra um registrador de scratch que outro helper já havia
// sobrescrito — `if (0)` era verdadeiro e `if (1)` era falso. Os valores precisam vir
// de um array indexado em runtime: literais são resolvidos em tempo de compilação e
// nunca chegam ao helper.
import { console } from "native:console";
import { describe, it, expect } from "native:test";

function countTruthy(values: number[]): number {
  let seen = 0;
  for (let i = 0; i < values.length; i++) {
    const v = values[i]!;
    if (v) {
      seen = seen + 1;
    }
  }
  return seen;
}

describe("value-truthy-dynamic", () => {
  it("treats a dynamic int 0 as falsy and 1 as truthy", () => {
    expect(countTruthy([0])).toBe(0);
    expect(countTruthy([1])).toBe(1);
    expect(countTruthy([2])).toBe(1);
    expect(countTruthy([-1])).toBe(1);
    expect(countTruthy([0, 1, 2])).toBe(2);
    expect(countTruthy([0, 0, 0])).toBe(0);
  });

  it("keeps string truthiness on the same dynamic path", () => {
    const words: string[] = ["", "a"];
    let seen = 0;
    for (let i = 0; i < words.length; i++) {
      const w = words[i]!;
      if (w) {
        seen = seen + 1;
      }
    }
    expect(seen).toBe(1);

    console.log("VALUE_TRUTHY_DYNAMIC_DONE");
  });
});
