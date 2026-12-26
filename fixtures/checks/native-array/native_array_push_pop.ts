import { console } from "native:console";
import { describe, it, expect } from "native:test";

describe("native-array-push-pop", () => {
  it("push appends element and returns new length", () => {
    const arr: number[] = [1, 2, 3];
    const len = arr.push(4);
    expect(len).toBe(4);
    expect(arr[3]).toBe(4);
    expect(arr.length).toBe(4);
  });

  it("push beyond initial capacity triggers growth", () => {
    const arr: number[] = [];
    arr.push(10);
    arr.push(20);
    arr.push(30);
    arr.push(40);
    arr.push(50);
    expect(arr.length).toBe(5);
    expect(arr[0]).toBe(10);
    expect(arr[4]).toBe(50);
  });

  it("push survives repeated buffer growth", () => {
    const arr: number[] = [];
    let i = 0;
    while (i < 40) {
      arr.push(i);
      i += 1;
    }
    expect(arr.length).toBe(40);
    expect(arr[0]).toBe(0);
    expect(arr[39]).toBe(39);
  });

  it("pop removes and returns last element", () => {
    const arr: number[] = [7, 8, 9];
    const val = arr.pop();
    expect(val).toBe(9);
    expect(arr.length).toBe(2);
  });

  it("pop on empty array returns undefined", () => {
    const arr: number[] = [];
    const val = arr.pop();
    expect(val).toBe(undefined);
  });

  it("push and pop round-trip", () => {
    const arr: number[] = [1];
    arr.push(2);
    arr.push(3);
    expect(arr.pop()).toBe(3);
    expect(arr.pop()).toBe(2);
    expect(arr.pop()).toBe(1);
    expect(arr.length).toBe(0);
  });

  console.log("NATIVE_ARRAY_PUSH_POP_DONE");
});
