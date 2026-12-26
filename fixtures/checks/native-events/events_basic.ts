import { console } from "native:console";
import { EventEmitter } from "native:events";
import { describe, it, expect } from "native:test";

describe("events-basic", () => {
  it("emits persistent and once listeners", () => {
    const events = new EventEmitter();
    let count = 0;
    events.on("tick", () => {
      count = count + 1;
    });
    events.once("tick", () => {
      count = count + 10;
    });
    expect(events.emit("tick")).toBe(true);
    expect(events.emit("tick")).toBe(true);
    expect(count).toBe(12);
    expect(events.listenerCount("tick")).toBe(1);
    console.log("EVENTS_DONE");
  });
});
