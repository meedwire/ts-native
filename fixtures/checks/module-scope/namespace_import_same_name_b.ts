// Imports the same module as the entry, as `common`, and reads it from a
// function called while this module's body runs.
import * as common from "./namespace_import_same_name_a.ts";

const read = (): string => common.flag + "/" + common.describe();
export const early: string = read();
export function late(): string { return read(); }
