import { console } from "native:console";
import { describe, it } from "native:test";

export class User {
  static value = 40;

  static sum(a: number, b: number): number {
    return a + b;
  }
}

describe("class-export-import-user", () => {
  it("compiles", () => {
    User.sum(User.value, 2);
    console.log("CLASS_EXPORT_IMPORT_USER_OK");
  });
});
