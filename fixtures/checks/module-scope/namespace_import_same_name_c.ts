// Imports an unrelated module as `common`: its functions must read that one.
import * as common from "./namespace_import_same_name_d.ts";

export function flagOf(): string { return common.flag; }
