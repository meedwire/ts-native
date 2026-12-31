// What the compiler runs of the engine to leave an app with less to do. The compiler runs in Bun, where the modules of ts-native the engine
// asks for do not exist: their names are given here to what Bun has, before the first file that asks for them is loaded.
import { plugin } from "bun";

plugin({
  name: "@meedwire/ts-native-ui-app",
  setup(build) {
    build.module("native:string", () => ({ exports: {}, loader: "object" }));
    build.module("native:map", () => ({ exports: { Map }, loader: "object" }));
  },
});
export const { writeSheet }: typeof import("./write-sheet.ts") = require("./write-sheet.ts");
export const { unsupportedCss }: typeof import("./check-css.ts") = require("./check-css.ts");
