import { expect, test } from "bun:test";

test("@meedwire/ts-native-ui/router compartilha o roteador e os componentes da raiz", async () => {
  const ui = await import("@meedwire/ts-native-ui");
  const routing = await import("@meedwire/ts-native-ui/router");
  expect(routing.router).toBe(ui.router);
  expect(routing.useRouter).toBe(ui.useRouter);
  expect(routing.Slot).toBe(ui.Slot);
  expect(routing.Stack).toBe(ui.Stack);
  expect(routing.Link).toBe(ui.Link);
});
