import { expect, test } from "bun:test";

test("o redirecionamento mantém a consulta e não cria uma volta para a raiz", async () => {
  const ui = await import("@meedwire/ts-native-ui");
  ui.replace("/");
  try {
    ui.__ntui_set_root_redirect("/orders");
    expect(ui.usePathname()).toBe("/orders");
    expect(ui.canGoBack()).toBe(false);
    ui.push("/dashboard");
    ui.back();
    expect(ui.usePathname()).toBe("/orders");
    expect(ui.canGoBack()).toBe(false);
    ui.replace("/?tab=open");
    expect(ui.usePathname()).toBe("/orders");
    expect(ui.useLocalSearchParams().tab).toBe("open");
  } finally {
    ui.__ntui_set_root_redirect("");
    ui.replace("/");
  }
});
