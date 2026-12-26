import { console as c } from "native:console";
import { describe as d, it as t, expect as e } from "native:test";

d("alias-suite", () => {
  t("alias-pass", () => {
    e(10 + 20).toBe(30);
    c.log("NATIVE_TEST_ALIAS_DONE");
  });
});
