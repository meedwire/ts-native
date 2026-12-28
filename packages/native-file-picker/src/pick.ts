// What is decided about a pick, the same on every system: what the filter lets in, the limit, giving up and the errors. The window and the
// reading come from outside (`picker.<system>.ts`), so all of this runs without one.

/** An extension with its dot: ".pfx". */
export type Extension = `.${string}`;
export interface PickOptions {
  /** What may be picked: pictures, or files of these extensions, in any case. Left out, any file. */
  accept?: "images" | readonly Extension[];
  /** The largest file taken, in bytes. A larger one is an error, and it is not brought to memory. */
  maxBytes?: number;
}
export interface PickedFile {
  /** The name, without the folder. */
  readonly name: string;
  /** The type the system gives it ("image/png"), or null when it gives none. It comes from outside: it does not say what the bytes are. */
  readonly type: string | null;
  /** In bytes. */
  readonly size: number;
  readonly bytes: Uint8Array;
  /** The bytes as base64, made when it is asked. */
  base64(): string;
}

/**
 * `too-large`: over `maxBytes`. `wrong-type`: not one of `accept`. `unreadable`: the system did not give its bytes. `busy`: a window is open
 * already. `unavailable`: the system did not open the window.
 */
export type FilePickerErrorCode = "too-large" | "wrong-type" | "unreadable" | "busy" | "unavailable";
// None says a name or what is in a file: an error ends in a log.
function messageOf(code: FilePickerErrorCode): string {
  if (code === "too-large") return "the file is larger than maxBytes";
  if (code === "wrong-type") return "the file is not one of those that accept lets in";
  if (code === "unreadable") return "the system did not give the bytes of the file";
  if (code === "busy") return "a window to pick files is open already";
  return "the system did not open its window to pick files";
}
export class FilePickerError extends Error {
  readonly code: FilePickerErrorCode;
  constructor(code: FilePickerErrorCode) {
    super("native-file-picker: " + messageOf(code));
    this.name = "FilePickerError";
    this.code = code;
  }
}

/** A file of the window, before it is read. */
export interface ChosenFile {
  readonly name: string;
  readonly type: string | null;
  /** null when the system does not know it before the end of the reading. */
  readonly size: number | null;
  /** null when it has more than `most` bytes. */
  read(most: number): Promise<Uint8Array | null>;
}
/** null when the person gave up. */
export type OpenPicker = (filter: Filter, many: boolean) => Promise<ChosenFile[] | null>;

/** Without dots and in lower case; null when any file goes. */
export interface Filter { readonly images: boolean; readonly extensions: readonly string[] | null }
const IMAGES: readonly string[] = ["png", "jpg", "jpeg", "webp", "gif", "bmp", "heic", "heif", "avif", "tif", "tiff"];
/** An array of bytes goes no further than this. */
const MOST = 0x7fffffff;

// Letters, digits and what is seen in extensions: a `*`, a `;` or a zero is something else for the window of Windows.
function isPlain(extension: string): boolean { return /^\.[a-z0-9_+-]+(\.[a-z0-9_+-]+)*$/.test(extension); }
export function filterOf(options: PickOptions): Filter {
  const accept = options.accept;
  if (accept === undefined) return { images: false, extensions: null };
  if (accept === "images") return { images: true, extensions: IMAGES };
  const extensions: string[] = [];
  for (const one of accept) {
    const small = one.toLowerCase();
    if (!isPlain(small)) throw new TypeError("native-file-picker: accept takes extensions such as \".pfx\"");
    extensions.push(small.slice(1));
  }
  if (extensions.length === 0) throw new TypeError("native-file-picker: accept has no extension; leave it out for any file");
  return { images: false, extensions };
}
function limitOf(options: PickOptions): number {
  const most = options.maxBytes;
  if (most === undefined) return MOST;
  if (!Number.isInteger(most) || most < 1) throw new RangeError("native-file-picker: maxBytes is a whole number of bytes, from 1 up");
  return Math.min(most, MOST);
}
/** The window of a system may let any name through: what is typed in it, or a type that many extensions share. */
function fits(filter: Filter, file: ChosenFile): boolean {
  if (filter.extensions === null) return true;
  if (filter.images && file.type !== null) return file.type.startsWith("image/");
  const name = file.name.toLowerCase();
  return filter.extensions.some((extension) => name.endsWith("." + extension));
}

// On Android who keeps the file says its name, and a program may write a file with it. macOS gives an accent apart from its letter.
function plainName(name: string): string { return name.slice(Math.max(name.lastIndexOf("/"), name.lastIndexOf("\\")) + 1).normalize("NFC"); }

let isOpen = false;
export async function pickWith(open: OpenPicker, options: PickOptions, many: boolean): Promise<PickedFile[] | null> {
  const filter = filterOf(options), most = limitOf(options);
  if (isOpen) throw new FilePickerError("busy");
  isOpen = true;
  try {
    const chosen = await open(filter, many);
    if (chosen === null || chosen.length === 0) return null;
    for (const file of chosen) {
      if (!fits(filter, file)) throw new FilePickerError("wrong-type");
      if (file.size !== null && file.size > most) throw new FilePickerError("too-large");
    }
    const picked: PickedFile[] = [];
    for (const file of chosen) {
      const bytes = await file.read(most);
      if (bytes === null) throw new FilePickerError("too-large");
      picked.push({ name: plainName(file.name), type: file.type, size: bytes.length, bytes, base64: (): string => base64Of(bytes) });
    }
    return picked;
  } finally { isOpen = false; }
}

/** The types that the window of Android shows. `typeOf` is what it knows of an extension: one that it does not know lets all through, and the name decides. */
export function androidTypes(filter: Filter, typeOf: (extension: string) => string | null): string[] {
  if (filter.images) return ["image/*"];
  if (filter.extensions === null) return ["*/*"];
  const types: string[] = [];
  for (const extension of filter.extensions) {
    const type = typeOf(extension);
    if (type === null) return ["*/*"];
    if (!types.includes(type)) types.push(type);
  }
  // Who keeps the file may know less of it than Android does.
  if (!types.includes("application/octet-stream")) types.push("application/octet-stream");
  return types;
}
export function windowsPatterns(filter: Filter): string {
  return filter.extensions === null ? "*.*" : filter.extensions.map((extension) => "*." + extension).join(";");
}

const DIGITS = new TextEncoder().encode("ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/"), PADDING = 61;
export function base64Of(bytes: Uint8Array): string {
  const length = bytes.length, text = new Uint8Array(Math.ceil(length / 3) * 4);
  for (let from = 0, to = 0; from < length; from += 3, to += 4) {
    const bits = ((bytes[from] ?? 0) << 16) | ((bytes[from + 1] ?? 0) << 8) | (bytes[from + 2] ?? 0);
    text[to] = DIGITS[bits >> 18] ?? 0;
    text[to + 1] = DIGITS[(bits >> 12) & 63] ?? 0;
    text[to + 2] = from + 1 < length ? DIGITS[(bits >> 6) & 63] ?? 0 : PADDING;
    text[to + 3] = from + 2 < length ? DIGITS[bits & 63] ?? 0 : PADDING;
  }
  return new TextDecoder().decode(text);
}
