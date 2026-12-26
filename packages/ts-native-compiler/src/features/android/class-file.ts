/** What a program can call of a class of Java, read from its `.class` file (chapter 4 of the JVM specification). */

export const ACCESS = { public: 0x1, static: 0x8, bridge: 0x40, varargs: 0x80, interface: 0x200, abstract: 0x400, synthetic: 0x1000 } as const;
const PROTECTED = 0x4;

export type Nullness = "present" | "unknown";
export interface JavaMethod {
  name: string;
  /** As JNI writes it: `(ILjava/lang/String;)V`. */
  descriptor: string;
  access: number;
  answer: Nullness;
  params: Nullness[];
  /** With type parameters: `<T:Ljava/lang/Object;>(Ljava/lang/Class<TT;>;)TT;`. */
  generic: string | undefined;
}
export interface JavaField { name: string; descriptor: string; access: number; answer: Nullness; constant: string | number | undefined }
/** Names are the ones of the file: `android/content/ClipData$Item`. */
export interface JavaClass { name: string; base: string | undefined; interfaces: string[]; access: number; methods: JavaMethod[]; fields: JavaField[]; /** The name of the file it was written in. */ source: string | undefined }

const NON_NULL = /\/(NonNull|NotNull|RecentlyNonNull|Nonnull);$/;

export function parseClass(file: Uint8Array): JavaClass {
  const view = new DataView(file.buffer, file.byteOffset, file.byteLength), decoder = new TextDecoder();
  let at = 0;
  const u1 = (): number => view.getUint8(at++);
  const u2 = (): number => { at += 2; return view.getUint16(at - 2); };
  const u4 = (): number => { at += 4; return view.getUint32(at - 4); };
  if (u4() !== 0xcafebabe) throw new Error("not a class file");
  at += 4;

  const texts = new Map<number, string>(), classes = new Map<number, number>(), numbers = new Map<number, number>();
  for (let index = 1, count = u2(); index < count; index += 1) {
    const tag = u1();
    if (tag === 1) { const length = u2(); texts.set(index, decoder.decode(file.subarray(at, at + length))); at += length; }
    else if (tag === 3) { numbers.set(index, view.getInt32(at)); at += 4; }
    else if (tag === 4) { numbers.set(index, view.getFloat32(at)); at += 4; }
    // A `long` that a number cannot hold stays without a value here: the program asks for it, and hears so.
    else if (tag === 5) { const long = view.getBigInt64(at), whole = Number(long); if (Number.isSafeInteger(whole)) numbers.set(index, whole); at += 8; index += 1; }
    else if (tag === 6) { numbers.set(index, view.getFloat64(at)); at += 8; index += 1; }
    else if (tag === 7 || tag === 8) classes.set(index, u2());
    else if (tag === 15) at += 3;
    else if (tag === 16 || tag === 19 || tag === 20) at += 2;
    else if (tag >= 9 && tag <= 12 || tag === 17 || tag === 18) at += 4;
    else throw new Error(`a constant of kind ${tag}`);
  }
  const text = (index: number): string => texts.get(index) ?? "";
  const named = (index: number): string => text(classes.get(index) ?? 0);

  /** Reads one annotation and answers its type. */
  const annotation = (): string => {
    const type = text(u2());
    for (let pairs = u2(); pairs > 0; pairs -= 1) { at += 2; element(); }
    return type;
  };
  const element = (): void => {
    const tag = String.fromCharCode(u1());
    if (tag === "e") at += 4;
    else if (tag === "@") annotation();
    else if (tag === "[") for (let count = u2(); count > 0; count -= 1) element();
    else at += 2;
  };
  const annotations = (): Nullness => {
    let present: Nullness = "unknown";
    for (let count = u2(); count > 0; count -= 1) if (NON_NULL.test(annotation())) present = "present";
    return present;
  };
  const member = (): { access: number; name: string; descriptor: string; answer: Nullness; given: Nullness[]; generic: string | undefined; constant: string | number | undefined; hidden: boolean } => {
    const access = u2(), name = text(u2()), descriptor = text(u2());
    let answer: Nullness = "unknown", given: Nullness[] = [], generic: string | undefined, constant: string | number | undefined;
    for (let count = u2(); count > 0; count -= 1) {
      const attribute = text(u2()), length = u4(), end = at + length;
      if (attribute === "Signature") generic = text(u2());
      else if (attribute === "ConstantValue") { const index = u2(); constant = numbers.get(index) ?? (classes.has(index) ? named(index) : undefined); }
      else if (/^Runtime(In)?[Vv]isibleAnnotations$/.test(attribute)) { if (annotations() === "present") answer = "present"; }
      else if (/^Runtime(In)?[Vv]isibleParameterAnnotations$/.test(attribute)) {
        const found: Nullness[] = [];
        for (let params = u1(); params > 0; params -= 1) found.push(annotations());
        given = found.map((one, index) => one === "present" ? one : given[index] ?? one);
      }
      at = end;
    }
    return { access, name, descriptor, answer, given, generic, constant, hidden: (access & (ACCESS.public | PROTECTED)) !== ACCESS.public };
  };

  const access = u2(), name = named(u2()), base = named(u2()), interfaces: string[] = [];
  for (let count = u2(); count > 0; count -= 1) interfaces.push(named(u2()));
  const fields: JavaField[] = [], methods: JavaMethod[] = [];
  for (let count = u2(); count > 0; count -= 1) {
    const { hidden, given: _given, generic: _generic, ...field } = member();
    if (!hidden && (field.access & ACCESS.synthetic) === 0) fields.push(field);
  }
  for (let count = u2(); count > 0; count -= 1) {
    const { hidden, constant: _constant, given, ...method } = member();
    if (hidden || (method.access & (ACCESS.synthetic | ACCESS.bridge)) !== 0 || method.name === "<clinit>") continue;
    // An inner class may take its outer object without saying so: the annotations are of the last parameters.
    const params = parameters(method.descriptor), before = params.length - given.length;
    methods.push({ ...method, params: params.map((_, index) => given[index - before] ?? "unknown") });
  }
  let source: string | undefined;
  for (let count = u2(); count > 0; count -= 1) {
    const attribute = text(u2()), end = u4() + at;
    if (attribute === "SourceFile") source = text(u2());
    at = end;
  }
  return { name, base: base === "" ? undefined : base, interfaces, access, methods, fields, source };
}

/** `(I[BLjava/lang/String;)V` has the parameters `I`, `[B` and `Ljava/lang/String;`. */
export function parameters(descriptor: string): string[] {
  return descriptor.slice(1, descriptor.indexOf(")")).match(/\[*(?:L[^;]+;|[BCDFIJSZ])/g) ?? [];
}
export function answerOf(descriptor: string): string { return descriptor.slice(descriptor.indexOf(")") + 1); }
