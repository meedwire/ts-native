import { describe, expect, test } from "bun:test";
import { checkName } from "./folder-name.ts";
import { isAppLink } from "./link-address.ts";
import { linkQueue } from "./link-queue.ts";

describe("addresses of the app", () => {
  test("have a scheme and no space or control character", () => {
    expect(isAppLink("myapp://order/1?x=%20")).toBe(true);
    for (const bad of ["", "myapp", "://x", "my app://x", "myapp://a b", "myapp://a\n", "a_b://x"]) expect(isAppLink(bad)).toBe(false);
  });

  test("wait for who listens", () => {
    const queue = linkQueue(), heard: string[] = [];
    queue.take("myapp://first");
    queue.take("not an address");
    const stop = queue.on((address) => heard.push(address));
    queue.take("myapp://second");
    stop();
    queue.take("myapp://third");
    expect(heard).toEqual(["myapp://first", "myapp://second"]);
    queue.on((address) => heard.push(address));
    expect(heard.at(-1)).toBe("myapp://third");
  });
});

test("a name cannot leave the folder", () => {
  expect(checkName("dev.nativets.prova", "an id")).toBe("dev.nativets.prova");
  for (const bad of ["", ".", "..", "a/b", "a\\b", "../x", ".hidden"]) expect(() => checkName(bad, "an id")).toThrow();
});
