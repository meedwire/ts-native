// WGSL syntax tree. The parser builds it; the checker annotates it in place
// (`ty`, `sym`, `constValue`, ...); the writers read only the annotated form.
import type { Pos } from "./diagnostic.ts";
import type { Type, StructType } from "./types.ts";

export interface Attr {
  name: string;
  args: Expr[];
  pos: Pos;
}

// ---- types written in source ----------------------------------------------

export interface TypeExpr {
  name: string;
  args: TemplateArg[];
  hasTemplate: boolean;
  pos: Pos;
}

export interface TypeArg {
  isType: true;
  type: TypeExpr;
}
export interface ExprArg {
  isType: false;
  expr: Expr;
}
export type TemplateArg = TypeArg | ExprArg;

// ---- expressions -----------------------------------------------------------

export interface ExprBase {
  pos: Pos;
  // Set by the checker. May be abstract until a context concretizes it.
  ty: Type | null;
  // Set by the checker for scalar abstract values it folded.
  constValue: number | undefined;
}

export interface LitExpr extends ExprBase {
  kind: "Lit";
  litKind: "int" | "float" | "bool";
  value: number;
  suffix: string;
}
export interface IdentExpr extends ExprBase {
  kind: "Ident";
  name: string;
  sym: Sym | null;
}
export interface CallExpr extends ExprBase {
  kind: "Call";
  name: string;
  template: TemplateArg[] | null;
  args: Expr[];
  // Filled by the checker: what the call resolved to.
  callKind: "" | "builtin" | "bitcast" | "user" | "convert" | "vector" | "matrix" | "array" | "struct";
  fn: FnDecl | null;
}
export interface UnaryExpr extends ExprBase {
  kind: "Unary";
  op: string;
  operand: Expr;
}
export interface BinaryExpr extends ExprBase {
  kind: "Binary";
  op: string;
  left: Expr;
  right: Expr;
}
export interface MemberExpr extends ExprBase {
  kind: "Member";
  object: Expr;
  member: string;
  // Swizzle component indices, empty for a struct field.
  swizzle: number[];
}
export interface IndexExpr extends ExprBase {
  kind: "Index";
  object: Expr;
  index: Expr;
}

export type Expr = LitExpr | IdentExpr | CallExpr | UnaryExpr | BinaryExpr | MemberExpr | IndexExpr;

// ---- symbols ---------------------------------------------------------------

export interface LocalSym {
  kind: "local";
  name: string;
  ty: Type;
  mutable: boolean;
  mangled: string;
  constValue: number | undefined;
}
export interface ParamSym {
  kind: "param";
  name: string;
  ty: Type;
  mangled: string;
}
export interface GlobalSym {
  kind: "global";
  decl: GlobalVarDecl;
}
export interface ConstSym {
  kind: "const";
  decl: ConstDecl;
}
export interface FnSym {
  kind: "fn";
  decl: FnDecl;
}
export type Sym = LocalSym | ParamSym | GlobalSym | ConstSym | FnSym;

// ---- statements ------------------------------------------------------------

export interface BlockStmt {
  kind: "Block";
  stmts: Stmt[];
  pos: Pos;
}
export interface DeclStmt {
  kind: "Decl";
  declKind: "let" | "var" | "const";
  name: string;
  typeExpr: TypeExpr | null;
  init: Expr | null;
  pos: Pos;
  sym: Sym | null;
  ty: Type | null;
}
export interface AssignStmt {
  kind: "Assign";
  op: string;
  // null for the phony assignment `_ = expr`.
  lhs: Expr | null;
  rhs: Expr;
  pos: Pos;
}
export interface IncDecStmt {
  kind: "IncDec";
  op: string;
  target: Expr;
  pos: Pos;
}
export interface IfStmt {
  kind: "If";
  cond: Expr;
  then: BlockStmt;
  else: Stmt | null;
  pos: Pos;
}
export interface ForStmt {
  kind: "For";
  init: Stmt | null;
  cond: Expr | null;
  update: Stmt | null;
  body: BlockStmt;
  pos: Pos;
}
export interface WhileStmt {
  kind: "While";
  cond: Expr;
  body: BlockStmt;
  pos: Pos;
}
export interface SwitchCase {
  selectors: Expr[];
  isDefault: boolean;
  body: BlockStmt;
  pos: Pos;
}
export interface SwitchStmt {
  kind: "Switch";
  selector: Expr;
  cases: SwitchCase[];
  pos: Pos;
}
export interface SimpleStmt {
  kind: "Break" | "Continue" | "Discard";
  pos: Pos;
}
export interface ReturnStmt {
  kind: "Return";
  value: Expr | null;
  pos: Pos;
}
export interface CallStmt {
  kind: "CallStmt";
  call: CallExpr;
  pos: Pos;
}

export type Stmt =
  | BlockStmt
  | DeclStmt
  | AssignStmt
  | IncDecStmt
  | IfStmt
  | ForStmt
  | WhileStmt
  | SwitchStmt
  | SimpleStmt
  | ReturnStmt
  | CallStmt;

// ---- declarations ------------------------------------------------------------

export interface StructMemberDecl {
  name: string;
  typeExpr: TypeExpr;
  attrs: Attr[];
  pos: Pos;
}
export interface StructDecl {
  kind: "Struct";
  name: string;
  members: StructMemberDecl[];
  pos: Pos;
  ty: StructType | null;
}
export interface AliasDecl {
  kind: "Alias";
  name: string;
  typeExpr: TypeExpr;
  pos: Pos;
}
export interface ConstDecl {
  kind: "Const";
  name: string;
  typeExpr: TypeExpr | null;
  init: Expr;
  pos: Pos;
  ty: Type | null;
  // Folded value of an abstract scalar constant.
  constValue: number | undefined;
  resolving: boolean;
}
export interface GlobalVarDecl {
  kind: "GlobalVar";
  name: string;
  // "" for textures and samplers.
  addressSpace: "" | "uniform" | "storage" | "private" | "workgroup" | "function";
  access: "" | "read" | "write" | "read_write";
  typeExpr: TypeExpr;
  init: Expr | null;
  attrs: Attr[];
  pos: Pos;
  ty: Type | null;
  group: number;
  binding: number;
  mangled: string;
}
export interface ParamDecl {
  name: string;
  typeExpr: TypeExpr;
  attrs: Attr[];
  pos: Pos;
  ty: Type | null;
  sym: Sym | null;
}
export interface FnDecl {
  kind: "Fn";
  name: string;
  params: ParamDecl[];
  returnType: TypeExpr | null;
  returnAttrs: Attr[];
  attrs: Attr[];
  body: BlockStmt;
  pos: Pos;
  stage: "" | "vertex" | "fragment" | "compute";
  workgroupSize: number[];
  returnTy: Type | null;
  mangled: string;
  // Filled by the checker.
  calls: FnDecl[];
  usedGlobals: GlobalVarDecl[];
  usesDiscard: boolean;
  // Derivatives or implicit-LOD sampling: only valid when reached from a fragment entry point.
  usesFragmentOnly: boolean;
}

export type Decl = StructDecl | AliasDecl | ConstDecl | GlobalVarDecl | FnDecl;

export interface ModuleAst {
  decls: Decl[];
}

// ---- constructors ---------------------------------------------------------------
//
// ntsc gives an object literal a typed layout only when its contextual type is a
// single interface. A literal written where the contextual type is a union
// (`Expr`, `Stmt`, `Sym`, ...) gets an untyped layout that narrowed reads do not
// match. Every union member is therefore built here, through its own interface,
// with the fields in declaration order.

export function astLit(pos: Pos, litKind: "int" | "float" | "bool", value: number, suffix: string): LitExpr {
  const e: LitExpr = { pos, ty: null, constValue: undefined, kind: "Lit", litKind, value, suffix };
  return e;
}
export function astIdent(pos: Pos, name: string): IdentExpr {
  const e: IdentExpr = { pos, ty: null, constValue: undefined, kind: "Ident", name, sym: null };
  return e;
}
export function astCall(pos: Pos, name: string, template: TemplateArg[] | null, args: Expr[]): CallExpr {
  const e: CallExpr = { pos, ty: null, constValue: undefined, kind: "Call", name, template, args, callKind: "", fn: null };
  return e;
}
export function astUnary(pos: Pos, op: string, operand: Expr): UnaryExpr {
  const e: UnaryExpr = { pos, ty: null, constValue: undefined, kind: "Unary", op, operand };
  return e;
}
export function astBinary(pos: Pos, op: string, left: Expr, right: Expr): BinaryExpr {
  const e: BinaryExpr = { pos, ty: null, constValue: undefined, kind: "Binary", op, left, right };
  return e;
}
export function astMember(pos: Pos, object: Expr, member: string): MemberExpr {
  const e: MemberExpr = { pos, ty: null, constValue: undefined, kind: "Member", object, member, swizzle: [] };
  return e;
}
export function astIndex(pos: Pos, object: Expr, index: Expr): IndexExpr {
  const e: IndexExpr = { pos, ty: null, constValue: undefined, kind: "Index", object, index };
  return e;
}

export function astTypeArg(type: TypeExpr): TemplateArg {
  const a: TypeArg = { isType: true, type };
  return a;
}
export function astExprArg(expr: Expr): TemplateArg {
  const a: ExprArg = { isType: false, expr };
  return a;
}

export function astIncDec(pos: Pos, op: string, target: Expr): IncDecStmt {
  const s: IncDecStmt = { kind: "IncDec", op, target, pos };
  return s;
}
export function astCallStmt(call: CallExpr): CallStmt {
  const s: CallStmt = { kind: "CallStmt", call, pos: call.pos };
  return s;
}
export function astWhile(pos: Pos, cond: Expr, body: BlockStmt): WhileStmt {
  const s: WhileStmt = { kind: "While", cond, body, pos };
  return s;
}
export function astReturn(pos: Pos, value: Expr | null): ReturnStmt {
  const s: ReturnStmt = { kind: "Return", value, pos };
  return s;
}
export function astSimple(pos: Pos, kind: "Break" | "Continue" | "Discard"): SimpleStmt {
  const s: SimpleStmt = { kind, pos };
  return s;
}
export function astIf(pos: Pos, cond: Expr, then: BlockStmt, elseStmt: Stmt | null): IfStmt {
  const s: IfStmt = { kind: "If", cond, then, else: elseStmt, pos };
  return s;
}
export function astFor(pos: Pos, init: Stmt | null, cond: Expr | null, update: Stmt | null, body: BlockStmt): ForStmt {
  const s: ForStmt = { kind: "For", init, cond, update, body, pos };
  return s;
}
export function astSwitch(pos: Pos, selector: Expr, cases: SwitchCase[]): SwitchStmt {
  const s: SwitchStmt = { kind: "Switch", selector, cases, pos };
  return s;
}

export function symLocal(name: string, ty: Type, mutable: boolean, mangled: string, constValue: number | undefined): Sym {
  const s: LocalSym = { kind: "local", name, ty, mutable, mangled, constValue };
  return s;
}
export function symParam(name: string, ty: Type, mangled: string): Sym {
  const s: ParamSym = { kind: "param", name, ty, mangled };
  return s;
}
export function symGlobal(decl: GlobalVarDecl): Sym {
  const s: GlobalSym = { kind: "global", decl };
  return s;
}
export function symConst(decl: ConstDecl): Sym {
  const s: ConstSym = { kind: "const", decl };
  return s;
}
