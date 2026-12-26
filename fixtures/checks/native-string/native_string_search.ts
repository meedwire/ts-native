import { console } from "native:console";
import { describe, it, expect } from "native:test";
import {} from "native:string";

describe("native-string-search", () => {
  it("supports search helpers", () => {
    expect("banana".indexOf("na")).toBe(2);
    expect("banana".indexOf("na", 3)).toBe(4);
    expect("banana".lastIndexOf("na")).toBe(4);
    expect("banana".lastIndexOf("na", 3)).toBe(2);

    expect("banana".startsWith("ban")).toBe(true);
    expect("banana".startsWith("na", 2)).toBe(true);
    expect("banana".endsWith("ana")).toBe(true);
    expect("banana".endsWith("ban", 3)).toBe(true);
    expect("banana".includes("nan")).toBe(true);
    expect("banana".includes("nan", 3)).toBe(false);

    expect("banana".indexOf("")).toBe(0);
    expect("banana".indexOf("", 4)).toBe(4);
    expect("banana".lastIndexOf("")).toBe(6);
    expect("banana".lastIndexOf("", 4)).toBe(4);
    expect("banana".includes("")).toBe(true);
    expect("banana".startsWith("", 2)).toBe(true);
    expect("banana".endsWith("", 2)).toBe(true);

    console.log("NATIVE_STRING_SEARCH_DONE");
  });
});
