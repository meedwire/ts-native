import { console } from "native:console";
import { describe, it } from "native:test";
import { User } from "./user";

describe("class-export-import", () => {
  it("compiles", () => {
    User.sum(User.value, 2);
    console.log("CLASS_EXPORT_IMPORT_OK");
  });
});
