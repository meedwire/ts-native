import { console } from "native:console";
import { describe, it, expect } from "native:test";
import { Map } from "native:map";

describe("native-map-iterators", () => {
  it("supports iterable constructor, forEach, and for...of", () => {
    const source = new Map<number, number>();
    source.set(3, 30);
    source.set(4, 40);
    const map = new Map<number, number>(source.entries());

    let forEachSum = 0;
    map.forEach((value, _key, _map) => {
      forEachSum = forEachSum + value;
    });

    let entriesSum = 0;
    for (const entry of map) {
      entriesSum = entriesSum + entry[1];
    }

    let keysSum = 0;
    for (const key of map.keys()) {
      keysSum = keysSum + key;
    }

    let valuesSum = 0;
    for (const value of map.values()) {
      valuesSum = valuesSum + value;
    }

    expect(forEachSum).toBe(70);
    expect(entriesSum).toBe(70);
    expect(keysSum).toBe(7);
    expect(valuesSum).toBe(70);
    console.log("NATIVE_MAP_ITERATORS_DONE");
  });
});

