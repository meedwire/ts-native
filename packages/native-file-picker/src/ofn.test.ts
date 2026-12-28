import { expect, test } from "bun:test";
import { filterTexts, nameOf, OFN, pathsOf } from "./ofn.ts";

test("OPENFILENAMEW is as the header of Windows lays it out in 64 bits", () => {
  // commdlg.h, in its order: u32 and u16 take their size, all the others 8, and each one starts at a multiple of its size.
  const fields = { lStructSize: 4, hwndOwner: 8, hInstance: 8, lpstrFilter: 8, lpstrCustomFilter: 8, nMaxCustFilter: 4, nFilterIndex: 4, lpstrFile: 8, nMaxFile: 4, lpstrFileTitle: 8, nMaxFileTitle: 4,
    lpstrInitialDir: 8, lpstrTitle: 8, Flags: 4, nFileOffset: 2, nFileExtension: 2, lpstrDefExt: 8, lCustData: 8, lpfnHook: 8, lpTemplateName: 8, pvReserved: 8, dwReserved: 4, FlagsEx: 4 };
  const at = new Map<string, number>();
  let end = 0;
  for (const [name, size] of Object.entries(fields)) { end = Math.ceil(end / size) * size; at.set(name, end); end += size; }
  const { bytes, size, owner, filter, filterIndex, file, fileRoom, flags } = OFN;
  expect([bytes, size, owner, filter, filterIndex, file, fileRoom, flags]).toEqual([Math.ceil(end / 8) * 8, ...["lStructSize", "hwndOwner", "lpstrFilter", "nFilterIndex", "lpstrFile", "nMaxFile", "Flags"].map((name) => at.get(name) ?? -1)]);
});

test("the answer is one path, or a folder and names", () => {
  expect(pathsOf(["C:\\loja\\a.pfx"])).toEqual(["C:\\loja\\a.pfx"]);
  expect(pathsOf(["C:\\loja", "a.png", "b.png"])).toEqual(["C:\\loja\\a.png", "C:\\loja\\b.png"]);
  expect(pathsOf(["C:\\", "a.png", "b.png"])).toEqual(["C:\\a.png", "C:\\b.png"]);
  expect(pathsOf([])).toEqual([]);
  expect(nameOf("C:\\loja\\a.pfx")).toBe("a.pfx");
});

test("the filter says to the person what it says to the system", () => { expect(filterTexts("*.pfx;*.p12")).toEqual(["*.pfx; *.p12", "*.pfx;*.p12"]); });
