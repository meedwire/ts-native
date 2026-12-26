import { console } from "native:console";
import { describe, it, expect } from "native:test";
import { Date } from "native:date";
import "native:string";

interface Transaction {
  id: number;
  at: Date;
}

function elapsedMs(from: Date, to: Date): number {
  return to.getTime() - from.getTime();
}

function latest(a: Date, b: Date): Date {
  return a > b ? a : b;
}

describe("date-usage-contract", () => {
  it("keeps a Date usable through an object field", () => {
    const tx: Transaction = { id: 7, at: new Date("2024-03-10T12:00:00Z") };
    expect(tx.at.getTime()).toBe(1710072000000);
    expect(tx.at.toISOString()).toBe("2024-03-10T12:00:00.000Z");
    const later = new Date("2024-03-10T12:00:05Z");
    expect(elapsedMs(tx.at, later)).toBe(5000);
    expect(tx.at < later).toBe(true);
  });

  it("keeps a Date usable through an array", () => {
    const stamps = [
      new Date("2024-03-10T00:00:00Z"),
      new Date("2024-03-10T01:00:00Z"),
      new Date("2024-03-10T02:30:00Z"),
    ];
    expect(stamps.length).toBe(3);
    expect(elapsedMs(stamps[0], stamps[2])).toBe(9000000);
    let span = 0;
    for (let i = 1; i < stamps.length; i++) {
      span = span + elapsedMs(stamps[i - 1], stamps[i]);
    }
    expect(span).toBe(9000000);
  });

  it("crosses function boundaries in both directions", () => {
    const start = new Date("2024-03-10T08:00:00Z");
    const end = new Date("2024-03-10T09:30:00Z");
    expect(elapsedMs(start, end)).toBe(5400000);
    expect(latest(start, end).getTime()).toBe(end.getTime());
    expect(latest(end, start).toISOString()).toBe("2024-03-10T09:30:00.000Z");
  });

  it("survives a conditional and a reassignment", () => {
    const a = new Date(1000);
    const b = new Date(5000);
    const picked = a.getTime() < b.getTime() ? b : a;
    expect(picked.getTime()).toBe(5000);
    expect(elapsedMs(a, picked)).toBe(4000);
    let cursor = new Date(1000);
    cursor = new Date(cursor.getTime() + 2000);
    expect(cursor.getTime()).toBe(3000);
    cursor.setTime(cursor.getTime() + 500);
    expect(cursor.getTime()).toBe(3500);
  });

  it("round trips through the string forms", () => {
    const original = new Date("2024-03-10T12:34:56.789Z");
    const viaIso = new Date(original.toISOString());
    expect(viaIso.getTime()).toBe(original.getTime());
    const viaUtc = new Date(original.toUTCString());
    expect(viaUtc.getTime()).toBe(1710074096000);
    const json = original.toJSON();
    expect(json).toBe("2024-03-10T12:34:56.789Z");
    const viaLocalString = new Date(original.toString());
    expect(viaLocalString.getTime()).toBe(1710074096000);
    console.log("DATE_USAGE_CONTRACT_DONE");
  });
});
