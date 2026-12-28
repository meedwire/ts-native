import { expect, test } from "bun:test";
import { androidTypes, base64Of, FilePickerError, filterOf, pickWith, windowsPatterns, type ChosenFile, type OpenPicker, type PickOptions } from "./pick.ts";

const file = (name: string, type: string | null, text: string, size: number | null = text.length): ChosenFile & { reads: number } => {
  const one = { name, type, size, reads: 0, read: async (most: number): Promise<Uint8Array | null> => { one.reads += 1; return text.length > most ? null : new TextEncoder().encode(text); } };
  return one;
};
const answers = (...files: ChosenFile[]): OpenPicker => async () => files;
async function refusal(run: Promise<unknown>): Promise<FilePickerError> {
  try { await run; } catch (error) { if (error instanceof FilePickerError) return error; throw error; }
  throw new Error("it was not refused");
}

test("what the person picked comes with its name, type, size and bytes", async () => {
  const [photo] = await pickWith(answers(file("Pão.png", "image/png", "abcd")), { accept: "images" }, false) ?? [];
  expect(photo).toMatchObject({ name: "Pão.png", type: "image/png", size: 4 });
  expect(photo?.bytes).toEqual(new Uint8Array([97, 98, 99, 100]));
  expect(photo?.base64()).toBe("YWJjZA==");
});

test("the size is the one of the bytes, whatever the system said before", async () => {
  const [one] = await pickWith(answers(file("a", null, "abc", null)), {}, false) ?? [];
  expect(one?.size).toBe(3);
});

test("a name has its accents joined, as it is typed: macOS gives them apart", async () => {
  const chosen = { name: "Pa\u0303o.png", type: null, size: 1, read: async (): Promise<Uint8Array | null> => new Uint8Array(1) };
  expect((await pickWith(async () => [chosen], {}, false))?.[0]?.name).toBe("P\u00e3o.png");
});
test("a name brings no folder with it", async () => {
  const names = await pickWith(answers(file("../../a.png", null, "a"), file("..\\b.png", null, "b")), {}, true);
  expect(names?.map((one) => one.name)).toEqual(["a.png", "b.png"]);
});

test("giving up is null, and a refusal of the system is an error", async () => {
  expect(await pickWith(async () => null, {}, true)).toBeNull();
  expect(await pickWith(answers(), {}, true)).toBeNull();
  const refused: OpenPicker = async () => { throw new FilePickerError("unavailable"); };
  expect((await refusal(pickWith(refused, {}, false))).code).toBe("unavailable");
});

test("one window at a time, and the next one opens after an error", async () => {
  let finish = (_files: ChosenFile[] | null): void => {};
  const first = pickWith(() => new Promise((resolve) => { finish = resolve; }), {}, false);
  expect((await refusal(pickWith(answers(file("a", null, "a")), {}, false))).code).toBe("busy");
  finish(null);
  expect(await first).toBeNull();
  await refusal(pickWith(answers(file("a.txt", null, "a")), { accept: [".pfx"] }, false));
  expect(await pickWith(answers(file("a", null, "a")), {}, false)).toHaveLength(1);
});

test("a file over the limit is refused before any is read, and while it is read when the system does not know its size", async () => {
  const small = file("a", null, "abc"), large = file("b", null, "abcd");
  expect((await refusal(pickWith(answers(small, large), { maxBytes: 3 }, true))).code).toBe("too-large");
  expect(small.reads + large.reads).toBe(0);
  const unknown = file("c", null, "abcd", null);
  expect((await refusal(pickWith(answers(unknown), { maxBytes: 3 }, false))).code).toBe("too-large");
  expect(unknown.reads).toBe(1);
  expect(await pickWith(answers(small), { maxBytes: 3 }, false)).toHaveLength(1);
});

test("what does not fit the filter is refused, also when the window let it through", async () => {
  const picks = (name: string, type: string | null, accept: NonNullable<PickOptions["accept"]>): Promise<unknown> => pickWith(answers(file(name, type, "a")), { accept }, false);
  const certificate = [".pfx", ".P12"] as const;
  expect(await picks("Loja.PFX", "application/octet-stream", certificate)).toHaveLength(1);
  expect(await picks("loja.p12", null, certificate)).toHaveLength(1);
  expect((await refusal(picks("loja.pfx.txt", "application/x-pkcs12", certificate))).code).toBe("wrong-type");
  expect((await refusal(picks("p12", null, certificate))).code).toBe("wrong-type");
  expect(await picks("no-extension", "image/webp", "images")).toHaveLength(1);
  expect(await picks("photo.JPEG", null, "images")).toHaveLength(1);
  expect((await refusal(picks("photo.png", "text/plain", "images"))).code).toBe("wrong-type");
  expect((await refusal(picks("photo", null, "images"))).code).toBe("wrong-type");
});

test("an error says neither the name nor the content of a file", async () => {
  for (const [name, options] of [["segredo.txt", { accept: [".pfx"] }], ["segredo.pfx", { maxBytes: 1 }]] as const) {
    const error = await refusal(pickWith(answers(file(name, null, "conteudo")), options, false));
    expect(`${error.name} ${error.message}`).not.toMatch(/segredo|conteudo/);
  }
});

test("a filter that a system could read as something else does not open the window", async () => {
  let opened = 0;
  const open: OpenPicker = async () => { opened += 1; return null; };
  for (const accept of [[], [".*"], [".a;*.b"], ["."], [".a\0b"], [".a/b"], [".a b"]] as const) expect(pickWith(open, { accept }, false)).rejects.toThrow(TypeError);
  for (const maxBytes of [0, -1, 1.5, NaN, Infinity]) expect(pickWith(open, { maxBytes }, false)).rejects.toThrow(RangeError);
  await Promise.resolve();
  expect(opened).toBe(0);
});

test("Android filters by type: a file it knows no type of is shown by all, and the name decides", () => {
  const known = (extension: string): string | null => extension === "png" ? "image/png" : extension === "pfx" || extension === "p12" ? "application/x-pkcs12" : null;
  expect(androidTypes(filterOf({}), known)).toEqual(["*/*"]);
  expect(androidTypes(filterOf({ accept: "images" }), known)).toEqual(["image/*"]);
  expect(androidTypes(filterOf({ accept: [".pfx", ".p12"] }), known)).toEqual(["application/x-pkcs12", "application/octet-stream"]);
  expect(androidTypes(filterOf({ accept: [".png", ".zpl"] }), known)).toEqual(["*/*"]);
});

test("Windows filters by patterns", () => {
  expect(windowsPatterns(filterOf({}))).toBe("*.*");
  expect(windowsPatterns(filterOf({ accept: [".PFX", ".p12"] }))).toBe("*.pfx;*.p12");
  expect(windowsPatterns(filterOf({ accept: "images" }))).toContain("*.png;*.jpg;*.jpeg;");
});

test("base64 is the one of everybody", () => {
  for (let length = 0; length < 70; length++) {
    const bytes = Uint8Array.from({ length }, (_, i) => (i * 97 + length * 31) & 255);
    expect(base64Of(bytes)).toBe(Buffer.from(bytes).toString("base64"));
  }
});
