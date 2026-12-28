import type { ChosenFile, Filter } from "./pick.ts";

// A system without this. The files of the others answer the same: what was chosen, not read yet, or null when the person gave up.
export async function openPicker(_filter: Filter, _many: boolean): Promise<ChosenFile[] | null> { throw new Error("native-file-picker: macOS, Windows, Android and iOS have this, and this system does not"); }
