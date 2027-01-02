/**
 * IR (Intermediate Representation) nodes for the Native TS Compiler.
 * Architecture-independent representation of program semantics.
 */

// --- Base types ---

/** new Error("msg") in throw context - creates Error struct with .message at runtime */
export interface IRNewError {
  kind: "NewError";
  message: string;
  /** The built-in constructor (`TypeError`, ...); `Error` when absent. */
  name?: string;
  loc?: SourceLoc;
}

export type IRNode =
  | IRLiteral
  | IRNewError
  | IRObjectLiteral
  | IRArrayLiteral
  | IRTemplateLiteral
  | IRTaggedTemplate
  | IRBinary
  | IRUnary
  | IRAssignment
  | IRIdentifier
  | IRMemberAccess
  | IRLoadField
  | IRStoreField
  | IRCheckPresence
  | IRSetPresence
  | IRClearPresence
  | IRNullishCoalescing
  | IRCall
  | IRAwaitExpression
  | IRConditional
  | IRPostfixIncDec
  | IRPrefixIncDec
  | IRClosure;

export interface IRClosure {
  kind: "Closure";
  functionName: string;
  environment: IRNode; // Usually an ObjectLiteral or Identifier
  /**
   * A named function expression that calls itself by name
   * (`function f() { ... f ... }`): `environment` is its own record
   * `{ "0": undefined, outer }`, and the new closure is stored in slot "0" of
   * that record, so `f` in the body is this closure (one record per evaluation).
   */
  selfSlot?: boolean;
  loc?: SourceLoc;
}

export interface IRObjectLiteral {
  kind: "ObjectLiteral";
  properties: Array<{ key: string; value: IRNode }>;
  typedLayout?: IRTypedObjectLayoutMeta;
  /** Set with `typedLayout`, whose order is the type's: the positions of `properties` in the order the source wrote them. Read it by `writtenOrder` (`ir/object-literal.ts`). */
  writtenOrder?: readonly number[];
  /**
   * Props sinteticas de `<Componente ... />`. O `loc` aponta para um
   * `JsxAttributes`, nao para um `ObjectLiteralExpression`, entao o pass de
   * layout precisa desta marca para achar o no e tipar o literal pela
   * INTERFACE DE PROPS do componente — que e como o callee le os campos.
   */
  jsxComponentProps?: boolean;
  /** The object of `...rest` in an object pattern: `loc` is the target of the rest, and its type types the literal. */
  objectRest?: boolean;
  /** The key of a class that is not at the top of its module; what names it has the same (`llvm/emitter/local-classes.ts`). */
  localClass?: string;
  loc?: SourceLoc;
}

export interface IRArrayLiteral {
  kind: "ArrayLiteral";
  elements: IRNode[];
  loc?: SourceLoc;
}

/** Template literal (non-tagged): `a ${b} c` */
export interface IRTemplateLiteral {
  kind: "TemplateLiteral";
  quasis: string[];
  expressions: IRNode[];
  loc?: SourceLoc;
}

/** Tagged template: `tag`a ${b}` */
export interface IRTaggedTemplate {
  kind: "TaggedTemplate";
  tag: IRNode;
  quasis: string[];
  raw: string[];
  expressions: IRNode[];
  loc?: SourceLoc;
}

export interface SourceLoc {
  file?: string;
  line: number;
  column: number;
}

export interface IRFieldLayoutRef {
  layoutId: string;
  field: string;
  fieldIndex: number;
  fieldOffset: number;
  optional: boolean;
  presenceWordOffset?: number;
  presenceBit?: number;
  /**
   * The layout's shape (field names in order, presence of optional fields), set
   * when the access was resolved from a structural type: the object may have
   * another layout, so the emitter compares shapes and reads by name otherwise.
   */
  shapeKeys?: string[];
  shapePresence?: Array<{ wordOffset: number; bit: number } | null>;
}

export interface IRTypedFieldDispatch {
  layoutId: string;
  /** The key's type is a union of texts and of nothing else, so the emitter may compare its bytes. */
  textKey?: true;
  cases: IRFieldLayoutRef[];
}

export interface IRTypedObjectLayoutFieldInit extends IRFieldLayoutRef {
  key: string;
  present: boolean;
}

export interface IRTypedObjectLayoutMeta {
  layoutId: string;
  fieldCount: number;
  presenceWordCount: number;
  fields: IRTypedObjectLayoutFieldInit[];
}

// --- Literals (Todo 1) ---

export type IRLiteral =
  | { kind: "Literal"; value: number; loc?: SourceLoc }
  | { kind: "StringLiteral"; value: string; loc?: SourceLoc }
  | { kind: "BooleanLiteral"; value: boolean; loc?: SourceLoc }
  | { kind: "NullLiteral"; loc?: SourceLoc }
  | { kind: "UndefinedLiteral"; loc?: SourceLoc };

// --- Arithmetic operators: +, -, *, /, %, ** ---

export type ArithmeticOp = "add" | "sub" | "mul" | "div" | "mod" | "pow";

// --- Logical operators: &&, ||, ! ---

export type LogicalOp = "and" | "or" | "not";

// --- Comparison and property presence: ==, ===, !=, !==, <, >, <=, >=, in, instanceof ---

export type ComparisonOp =
  | "eq"
  | "strictEq"
  | "ne"
  | "strictNe"
  | "lt"
  | "le"
  | "gt"
  | "ge"
  | "in"
  | "instanceOf";

// --- Bitwise: &, |, ^, ~, <<, >>, >>> ---

export type BitwiseOp =
  | "band"
  | "bor"
  | "bxor"
  | "bnot"
  | "shl"
  | "shr"
  | "ushr";

// --- Binary expression (arithmetic, logical, comparison, bitwise) ---

export interface IRBinary {
  kind: "Binary";
  op: ArithmeticOp | LogicalOp | ComparisonOp | BitwiseOp;
  left: IRNode;
  right: IRNode;
  /** Raw relational operands proven to derive from signed native i32/isize. */
  rawCompareSigned?: boolean;
  loc?: SourceLoc;
}

// --- Unary expression (!, ~, etc) ---

export interface IRUnary {
  kind: "Unary";
  op: "not" | "bnot" | "neg" | "pos" | "typeof";
  operand: IRNode;
  loc?: SourceLoc;
}

// --- Assignment: =, arithmetic and bitwise compound operators ---

export type AssignOp =
  | "assign"
  | "addAssign"
  | "subAssign"
  | "mulAssign"
  | "divAssign"
  | "modAssign"
  | "powAssign"
  | "bandAssign"
  | "borAssign"
  | "bxorAssign"
  | "shlAssign"
  | "shrAssign"
  | "ushrAssign";

export interface IRAssignment {
  kind: "Assignment";
  op: AssignOp;
  target: IRIdentifier | IRMemberAccess;
  value: IRNode;
  /**
   * Of a local that holds a text a loop puts together (`optimizer/text-append-pass.ts`). `append`: `target += value` may write at
   * the end of the text in place. `seal`: `target = target`, after which the text is one that anybody may hold.
   */
  text?: "append" | "seal";
  loc?: SourceLoc;
}

// --- Postfix inc/dec: i++ and i-- (returns OLD value, then updates) ---

export interface IRPostfixIncDec {
  kind: "PostfixIncDec";
  op: "inc" | "dec";
  target: IRIdentifier | IRMemberAccess;
  loc?: SourceLoc;
}

// --- Prefix inc/dec: ++i and --i (updates, then returns NEW value) ---

export interface IRPrefixIncDec {
  kind: "PrefixIncDec";
  op: "inc" | "dec";
  target: IRIdentifier | IRMemberAccess;
  loc?: SourceLoc;
}

// --- Identifier ---

export interface IRIdentifier {
  kind: "Identifier";
  name: string;
  /** Names a class that is not at the top of its module. */
  localClass?: string;
  loc?: SourceLoc;
}

// --- Access: obj.prop, obj["prop"] ---

export interface IRMemberAccess {
  kind: "MemberAccess";
  object: IRNode;
  property: string | IRNode; // string for obj.prop, IRNode for obj[expr]
  computed: boolean;
  /** Checker-owned receiver proof; never inferred from the property name. */
  receiverType?: "array";
  /**
   * `a[i]` com `a: number[]` e `i: number` (prova do checker): o valor lido e `number`, ou `undefined` fora do
   * array. A lane de double (number-lane.ts) le o elemento direto para o registrador FP; fora do array o
   * `undefined` vira NaN em `+ - * /`, `< <= > >=` e `Math.*` (e igualdade nao aceita este operando).
   */
  numberElement?: true;
  /**
   * `obj.prop` cujo tipo estatico, pelo checker, e exatamente `number` (nao uniao, nao `any`, nao opcional).
   * Permite ao compilador tratar o valor como numero sem olhar o nome da propriedade (convencao FP, locais crus).
   */
  numberField?: true;
  typedDispatch?: IRTypedFieldDispatch;
  /**
   * A read of a captured source binding (`x` lives in a closure record slot): the binding's name. The node
   * stands for the identifier `x`, not for a property access, so passes that match a use to its source
   * expression (receiver types, singleton imports) look for an identifier of that name at `loc`.
   */
  capturedBinding?: string;
  /** Names a class that is not at the top of its module. */
  localClass?: string;
  loc?: SourceLoc;
}

/** Typed field load resolved by layout planner/pass: obj.field via fixed offset. */
export interface IRLoadField extends IRFieldLayoutRef {
  kind: "LoadField";
  object: IRNode;
  /** Prova do checker: a propriedade lida e exatamente `number` (ver `IRMemberAccess.numberField`). */
  numberField?: true;
  loc?: SourceLoc;
}

/** Typed field store resolved by layout planner/pass: obj.field = value via fixed offset. */
export interface IRStoreField extends IRFieldLayoutRef {
  kind: "StoreField";
  object: IRNode;
  value: IRNode;
  loc?: SourceLoc;
}

/** Presence test for optional typed field. */
export interface IRCheckPresence extends IRFieldLayoutRef {
  kind: "CheckPresence";
  object: IRNode;
  loc?: SourceLoc;
}

/** Presence set for optional typed field. */
export interface IRSetPresence extends IRFieldLayoutRef {
  kind: "SetPresence";
  object: IRNode;
  loc?: SourceLoc;
}

/** Presence clear for optional typed field (`delete obj.opt`). */
export interface IRClearPresence extends IRFieldLayoutRef {
  kind: "ClearPresence";
  object: IRNode;
  clearSlotToUndefined?: boolean;
  loc?: SourceLoc;
}

// --- Nullish coalescing: a ?? b ---

export interface IRNullishCoalescing {
  kind: "NullishCoalescing";
  left: IRNode;
  right: IRNode;
  loc?: SourceLoc;
}

// --- Call expression ---

export type TypedElementKind = "i8" | "u8" | "u8c" | "i16" | "u16" | "i32" | "u32" | "any";

export interface IRCall {
  kind: "Call";
  /** Guard the resolved callable before evaluating arguments (fn?.()). */
  optionalCall?: boolean;
  callee: IRNode;
  args: IRNode[];
  thisArg?: IRNode;
  /**
   * `fn.call(t, ...)` / `fn.apply(t, list)`: `args[0]` is the `this` of the call
   * (evaluated before the arguments), not an argument. Kept in `args` so every
   * pass that visits arguments visits it.
   */
  explicitThis?: boolean;
  /**
   * `fn.apply(t, list)` and `f(...xs)`: the last element of `args` is an array
   * holding every argument, placed at run time.
   */
  spreadArgs?: boolean;
  isNew?: boolean;
  /**
   * An element function of a typed array, and the element type the static type proves (`any`: none). The emitter
   * reads and writes an integer element in place (llvm/emitter/typed-element.ts); the call is what it does otherwise.
   */
  typedElement?: TypedElementKind;
  /** The function branch of a `new` whose class the emitter could not see: called as before. */
  dynamicNew?: boolean;
  /**
   * `value.method(...)` of a type that a Date, a list or a text fits (`{ getDate(): number }`): these keep no method, so the property is not there. When what
   * was read is no function, `test(value)` says whether it is one of them, and `call(value, ...args)` is the answer (features/builtin-methods).
   */
  builtin?: { test: IRIdentifier; call: IRIdentifier };
  /** `new` of a value that is not a class's name (an option, a return value): classes keep `__construct` for it. */
  dynamicTarget?: boolean;
  /** `__ntsc_layout_is_native<T>(v)`: T's shape, set by resolve-typed-layout-pass. */
  layoutShape?: {
    keys: string[];
    presence: Array<{ wordOffset: number; bit: number } | null>;
  };
  loc?: SourceLoc;
}

export interface IRAwaitExpression {
  kind: "AwaitExpression";
  operand: IRNode;
  /** In a generator: a `yield`, a `yield*`, or the wait for the first `next()` after what the parameters evaluate. Without it, an `await`. */
  yields?: "value" | "delegate" | "start";
  loc?: SourceLoc;
}

// --- Conditional: a ? b : c ---

export interface IRConditional {
  kind: "Conditional";
  condition: IRNode;
  consequent: IRNode;
  alternate: IRNode;
  loc?: SourceLoc;
}

// --- Top-level statements (program) ---

export interface IRIfStatement {
  kind: "if";
  condition: IRNode;
  then: TopLevelStmt[];
  else?: TopLevelStmt[];
  loc?: SourceLoc;
}

export interface IRForStatement {
  kind: "for";
  init: TopLevelStmt[];
  condition: IRNode;
  update: IRNode | null;
  body: TopLevelStmt[];
  /** Optional optimizer hint id generated in optimization pipeline. */
  optHintId?: string;
  /** Label for break outer / continue outer. */
  label?: string;
  loc?: SourceLoc;
}

/** for (const key in obj) or for (key in obj) with key declared before. TS does not allow destructuring in for...in. */
export interface IRForInStatement {
  kind: "forIn";
  variable: string;
  /** When true, variable is declared outside the loop - reuse existing slot. */
  reuseVariable?: boolean;
  object: IRNode;
  body: TopLevelStmt[];
  label?: string;
  loc?: SourceLoc;
}

/** for (const item of arr) - elements resolved at compile time (array literal or const with array init) */
export interface IRForOfStatement {
  kind: "forOf";
  variable: string;
  iterable: IRNode;
  body: TopLevelStmt[];
  label?: string;
  loc?: SourceLoc;
}

/** while (cond) { body } */
export interface IRWhileStatement {
  kind: "while";
  condition: IRNode;
  body: TopLevelStmt[];
  /** Optional optimizer hint id generated in optimization pipeline. */
  optHintId?: string;
  label?: string;
  loc?: SourceLoc;
}

/** do { body } while (cond) */
export interface IRDoWhileStatement {
  kind: "doWhile";
  condition: IRNode;
  body: TopLevelStmt[];
  label?: string;
  loc?: SourceLoc;
}

/** switch (expr) { case 1: ... break; default: ... } */
export type IRSwitchClause =
  | { type: "case"; value: IRNode; body: TopLevelStmt[] }
  | { type: "default"; body: TopLevelStmt[] };

export interface IRSwitchStatement {
  kind: "switch";
  discriminant: IRNode;
  clauses: IRSwitchClause[];
  label?: string;
  loc?: SourceLoc;
}

/** break; or break label; - jumps to end of innermost/labeled loop or switch. */
export interface IRBreakStatement {
  kind: "break";
  /** When set, break exits the labeled statement. */
  label?: string;
  loc?: SourceLoc;
}

/** continue; or continue label; - jumps to next iteration of loop. */
export interface IRContinueStatement {
  kind: "continue";
  label?: string;
  loc?: SourceLoc;
}

/** try { body } catch (e?) { catchBody } finally { finallyBody } */
export interface IRTryStatement {
  kind: "try";
  tryBody: TopLevelStmt[];
  /** When absent, exceptions propagate (rethrow after finally). */
  catchClause?: {
    /** Optional: catch (e) - e receives the thrown value. */
    variable?: string;
    body: TopLevelStmt[];
  };
  finallyBlock?: TopLevelStmt[];
  loc?: SourceLoc;
}

/** throw expr; - unwinds to nearest catch via setjmp/longjmp. */
export interface IRThrowStatement {
  kind: "throw";
  expression: IRNode;
  loc?: SourceLoc;
}

export type IRTypeHint =
  | "number"
  | "boolean"
  | "null"
  | "undefined"
  | "string"
  | "unknown"
  | "object"
  | "array"
  | "function"
  | "error";

/**
 * Raw C-ABI kind of a param/return on a raw-ABI entry function (JNI or abi.c).
 * Selects the register file and the box/unbox performed by the entry wrapper.
 */
export type IRRawJniAbiKind =
  | "jvoid"
  | "jboolean"
  | "jint"
  // u32 de um entry C: os 32 bits baixos, zero-estendidos (os altos de um UINT sao
  // indefinidos na ABI da Microsoft e nao podem virar parte do valor).
  | "juint"
  | "jlong"
  | "jfloat"
  | "jdouble"
  | "jstring"
  | "jarray"
  | "jintArray"
  | "jlongArray"
  | "jfloatArray"
  | "jdoubleArray"
  | "jbooleanArray"
  | "jbyteArray"
  | "jshortArray"
  | "jcharArray"
  // `usize`, `isize`, `ptr`: uma palavra que é um número, com que se faz conta.
  | "jword"
  // Handle (`opaque`, `JNIEnv`): os bits passam como estão.
  | "jopaque";

/** Scalar and pointer types supported at the native call boundary. */
export interface IRFfiType {
  kind: "pointer" | "integer" | "bool" | "f32" | "f64" | "i64" | "u64" | "utf8" | "void" | "unsupported";
  typeName?: string;
}

/** Native binding metadata; indirect invokers carry their address as parameter zero. */
export interface IRFfiBinding {
  kind: "lib" | "table" | "indirect";
  symbol: string;
  libraryName?: string;
  tableName?: string;
  receiverIndex?: number;
  tableSlot?: number;
  abi?: string;
  /** Explicit fixed prefix for a typed, integer/pointer-only C variadic call. */
  variadicFixedArity?: number;
  paramTypes: IRFfiType[];
  returnType: IRFfiType;
  rawJniParamAbiKinds?: IRRawJniAbiKind[];
  rawJniReturnAbiKind?: IRRawJniAbiKind;
}

/** function name(params) { body } - top-level function declaration */
export interface IRFunctionDeclaration {
  kind: "function";
  name: string;
  params: string[];
  ffi?: IRFfiBinding;
  paramTypes?: IRTypeHint[];
  returnType?: IRTypeHint;
  /** Checker facts are authoritative, including mixed unions represented as unknown. */
  returnTypeSource?: "checker";
  /** What each parameter was declared to be, when all of them have a type of native:ffi: a whole machine word (`usize`, `i32`…) or a double (`f64`). */
  machineParams?: readonly ("word" | "real")[];
  /** The body stops and goes on: a state machine makes it (`optimizer/lower-async-pass.ts`). */
  isAsync?: boolean;
  /** And its caller asks for each value: a `function*`, or an `async function*`. */
  generator?: "sync" | "async";
  body: TopLevelStmt[];
  loc?: SourceLoc;
  // Raw-ABI entry metadata (attached in the lowerer for @jni classes and
  // abi.c exports). When present, the emitter emits a C-ABI entry wrapper
  // that reads raw scalars from arg registers (no TS env pointer) and normalizes
  // the boxed return back to a raw scalar. "jni" prepends env/thiz; "c" does not.
  rawAbi?: "jni" | "c" | "value";
  rawJniParamAbiKinds?: IRRawJniAbiKind[];
  rawJniReturnAbiKind?: IRRawJniAbiKind;
  rawJniReturnKind?: "number" | "boolean" | "string" | "void" | "opaque";
  // @abi("value", "raw-return"): untag the tagged-int result into a raw C
  // integer in the value-ABI entry wrapper (for C callers that read a plain
  // scalar). Only valid with rawAbi "value"; a call of the program does not go through it.
  rawAbiRawReturn?: boolean;
  // @abi("value", "raw-param"): os parâmetros chegam como palavra CRUA, sem tag —
  // o simétrico de "raw-return". Necessário para entradas que recebem endereço de
  // um chamador C: taggear um ponteiro numa palavra de 32 bits perde os 3 bits
  // altos. Só válido com rawAbi "value".
  rawAbiRawParams?: boolean;
  // Lane RAW: a função pertence a um módulo declarado com a diretiva `"use raw"`
  // (kernels de runtime: GC, timers). Dentro dela todo `number` é uma palavra de
  // máquina CRUA, sem tag — literais, aritmética, comparação, `mem.*`, chamadas
  // entre funções raw. Um endereço nunca passa por `(p << 3) | 1`, que numa palavra
  // de 32 bits perde os 3 bits altos. Fechado: valor raw em contexto de Value
  // genérico é erro de compilação, não box silencioso.
  rawLane?: boolean;
  /**
   * The body reads its `this` (a function, function expression or object-literal
   * method, not a class member): the prologue keeps the `this` the call passed.
   */
  bindsThis?: boolean;
  /**
   * `...name` is the parameter at this index: the prologue replaces it with an
   * array of the arguments passed from this index on (the call passes its count).
   */
  restIndex?: number;
}

/** return expr; - returns from the current function */
export interface IRReturnStatement {
  kind: "return";
  value?: IRNode;
  loc?: SourceLoc;
}

export type TopLevelStmt = TopLevelStmtBase & {
  // Statement de um modulo `"use raw"` (ver IRFunctionDeclaration.rawLane). Vale
  // tambem para o codigo TOP-LEVEL do modulo — e onde as constantes `const X = 536`
  // sao inicializadas; sem isso elas seriam boxadas na init e lidas cruas depois
  // (crash real: ntsc_counter_read recebia 0x10c1 = (536<<3)|1 como slotOff).
  rawLane?: boolean;
};
export type TopLevelStmtBase =
  | { kind: "expr"; ir: IRNode }
  /** `numberTyped`, `booleanTyped`, `stringTyped`: what the checker declares, true of every value the variable ever holds. */
  | { kind: "decl"; name: string; initializer: IRNode; numberTyped?: true; booleanTyped?: true; stringTyped?: true }
  | IRIfStatement
  | IRForStatement
  | IRForInStatement
  | IRForOfStatement
  | IRWhileStatement
  | IRDoWhileStatement
  | IRSwitchStatement
  | IRBreakStatement
  | IRContinueStatement
  | IRTryStatement
  | IRThrowStatement
  | IRFunctionDeclaration
  | IRReturnStatement;
