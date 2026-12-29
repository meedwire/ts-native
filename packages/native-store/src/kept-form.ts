// What of a state can be compared with a text of JSON: the fields that hold data. An action, a `Map`, a date or a choice between objects has no form that a
// text proves, and its field is left out: `JsonReader` passes by what the form does not name.

type Scalar = string | number | boolean | null | undefined;
type HasMethod<T> = true extends { [K in keyof T]-?: NonNullable<T[K]> extends (...args: never[]) => unknown ? true : false }[keyof T] ? true : false;
type Both<T> = (T extends unknown ? (one: T) => void : never) extends (one: infer All) => void ? All : never;
type IsOne<T> = [T] extends [Both<T>] ? true : false;

/** The form of a value, or `never` when a text does not prove it. */
type Form<T> = [T] extends [Scalar] ? T
  : [Extract<T, string | number | boolean>] extends [never] ? FormOfObject<NonNullable<T>, Extract<T, null | undefined>> : never;
type FormOfObject<T, Empty> = [T] extends [readonly (infer One)[]] ? ([Form<One>] extends [never] ? never : Form<One>[] | Empty)
  : [T] extends [(...args: never[]) => unknown] ? never
  : string extends keyof T ? ([Form<T[keyof T]>] extends [never] ? never : { [key: string]: Form<T[keyof T]> } | Empty)
  : IsOne<T> extends true ? (HasMethod<T> extends true ? never : Fields<T & Always> | Empty) : never;

/** No object has it: with it a form always names a field, even when no field of the object has one. */
interface Always { readonly "\u0000"?: null }
type Fields<T> = { [K in keyof T as [Form<T[K]>] extends [never] ? never : K]: Form<T[K]> };

/** Not `Partial`: the compiler gives no fixed form to a type of the library. */
type Loose<T> = { [K in keyof T]?: T[K] };

/** The form of what was kept of a state `S`, which `persist` puts over it. Every field may be missing: the state has the one it started with. */
export type KeptForm<S> = [S] extends [object] ? Loose<Fields<S & Always>> : unknown;
