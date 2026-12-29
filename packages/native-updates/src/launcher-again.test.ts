import { expect, test } from "bun:test";
import { argumentsOf } from "./launcher-again.ts";

test("the app gets what the person opened it with, as it was written", () => {
  expect([`"C:\\Program Files\\App\\App.exe" "two words" --x`, `C:\\App.exe app de pedidos://order/1`, `"C:\\App.exe"`, "C:\\App.exe", `"broken`].map(argumentsOf))
    .toEqual([`"two words" --x`, "app de pedidos://order/1", "", "", ""]);
});
