import { console } from "native:console";
import { describe, it, expect } from "native:test";
import { Set } from "native:set";

describe("native-set-iterators", () => {
  it("supports iterable constructor, forEach, and for...of", () => {
    const source = new Set<number>();
    source.add(3);
    source.add(4);
    const set = new Set<number>(source.values());

    let forEachSum = 0;
    set.forEach((value, key, _set) => {
      forEachSum = forEachSum + value + key;
    });

    let valuesSum = 0;
    for (const value of set) {
      valuesSum = valuesSum + value;
    }

    let keysSum = 0;
    for (const key of set.keys()) {
      keysSum = keysSum + key;
    }

    let valuesSum2 = 0;
    for (const value of set.values()) {
      valuesSum2 = valuesSum2 + value;
    }

    let entriesSum = 0;
    for (const entry of set.entries()) {
      entriesSum = entriesSum + entry[0] + entry[1];
    }

    expect(forEachSum).toBe(14);
    expect(valuesSum).toBe(7);
    expect(keysSum).toBe(7);
    expect(valuesSum2).toBe(7);
    expect(entriesSum).toBe(14);
    console.log("NATIVE_SET_ITERATORS_DONE");
  });
});
