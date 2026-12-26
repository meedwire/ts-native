// WGSL parser: recursive descent over the token list. Stops at the first
// syntax error (thrown as WgslSyntaxError).
import { syntaxError } from "./diagnostic.ts";
import type { Pos } from "./diagnostic.ts";
import { T_EOF, T_FLOAT, T_IDENT, T_INT, T_PUNCT, wgslTokenize } from "./lexer.ts";
import type { Token } from "./lexer.ts";
import {
  astBinary,
  astCall,
  astCallStmt,
  astExprArg,
  astFor,
  astIdent,
  astIf,
  astIncDec,
  astIndex,
  astLit,
  astMember,
  astReturn,
  astSimple,
  astSwitch,
  astTypeArg,
  astUnary,
  astWhile,
} from "./ast.ts";
import type {
  AliasDecl,
  AssignStmt,
  Attr,
  BlockStmt,
  CallExpr,
  ConstDecl,
  Decl,
  DeclStmt,
  Expr,
  FnDecl,
  GlobalVarDecl,
  ModuleAst,
  ParamDecl,
  Stmt,
  StructDecl,
  StructMemberDecl,
  SwitchCase,
  TemplateArg,
  TypeExpr,
} from "./ast.ts";

interface Parser {
  toks: Token[];
  i: number;
}

// Identifiers that open a template list when followed by `<` in an expression.
const TEMPLATE_NAMES = [
  "vec2", "vec3", "vec4",
  "mat2x2", "mat2x3", "mat2x4", "mat3x2", "mat3x3", "mat3x4", "mat4x2", "mat4x3", "mat4x4",
  "array", "ptr", "atomic", "bitcast",
  "texture_1d", "texture_2d", "texture_2d_array", "texture_3d", "texture_cube", "texture_cube_array",
  "texture_multisampled_2d",
  "texture_storage_1d", "texture_storage_2d", "texture_storage_2d_array", "texture_storage_3d",
];

const ASSIGN_OPS = ["=", "+=", "-=", "*=", "/=", "%=", "&=", "|=", "^=", "<<=", ">>="];

function isTemplateName(name: string): boolean {
  return TEMPLATE_NAMES.indexOf(name) >= 0;
}

function posOf(t: Token): Pos {
  return { line: t.line, col: t.col };
}

function peek(p: Parser): Token {
  return p.toks[p.i]!;
}

function peekAt(p: Parser, offset: number): Token {
  const idx = p.i + offset;
  return idx < p.toks.length ? p.toks[idx]! : p.toks[p.toks.length - 1]!;
}

function advance(p: Parser): Token {
  const t = p.toks[p.i]!;
  if (t.kind !== T_EOF) p.i++;
  return t;
}

function isPunct(t: Token, text: string): boolean {
  return t.kind === T_PUNCT && t.text === text;
}

function isIdent(t: Token, text: string): boolean {
  return t.kind === T_IDENT && t.text === text;
}

function describeToken(t: Token): string {
  return t.kind === T_EOF ? "end of file" : "'" + t.text + "'";
}

function expectPunct(p: Parser, text: string): Token {
  const t = peek(p);
  if (!isPunct(t, text)) throw syntaxError(posOf(t), "expected '" + text + "', found " + describeToken(t));
  return advance(p);
}

function expectIdent(p: Parser): Token {
  const t = peek(p);
  if (t.kind !== T_IDENT) throw syntaxError(posOf(t), "expected identifier, found " + describeToken(t));
  return advance(p);
}

// Consumes one `>` closing a template list, splitting `>>`, `>=` and `>>=`.
function expectCloseAngle(p: Parser): void {
  const t = peek(p);
  if (t.kind === T_PUNCT) {
    if (t.text === ">") {
      advance(p);
      return;
    }
    if (t.text === ">>" || t.text === ">=" || t.text === ">>=") {
      p.toks[p.i] = {
        kind: T_PUNCT,
        text: t.text.slice(1),
        line: t.line,
        col: t.col + 1,
        value: 0,
        suffix: "",
      };
      return;
    }
  }
  throw syntaxError(posOf(t), "expected '>', found " + describeToken(t));
}

// ---- attributes ------------------------------------------------------------

function parseAttrs(p: Parser): Attr[] {
  const attrs: Attr[] = [];
  while (isPunct(peek(p), "@")) {
    const at = advance(p);
    const name = expectIdent(p);
    const args: Expr[] = [];
    if (isPunct(peek(p), "(")) {
      advance(p);
      while (!isPunct(peek(p), ")")) {
        args.push(parseExpr(p));
        if (isPunct(peek(p), ",")) advance(p);
        else break;
      }
      expectPunct(p, ")");
    }
    attrs.push({ name: name.text, args, pos: posOf(at) });
  }
  return attrs;
}

// ---- types -----------------------------------------------------------------

function parseTypeExpr(p: Parser): TypeExpr {
  const name = expectIdent(p);
  let args: TemplateArg[] = [];
  let hasTemplate = false;
  if (isPunct(peek(p), "<")) {
    hasTemplate = true;
    args = parseTemplateArgs(p);
  }
  return { name: name.text, args, hasTemplate, pos: posOf(name) };
}

function parseTemplateArgs(p: Parser): TemplateArg[] {
  expectPunct(p, "<");
  const args: TemplateArg[] = [];
  for (;;) {
    const t = peek(p);
    if (t.kind === T_IDENT) {
      const save = p.i;
      const type = parseTypeExpr(p);
      const after = peek(p);
      if (isPunct(after, ",") || isPunct(after, ">") || isPunct(after, ">>") || isPunct(after, ">=") || isPunct(after, ">>=")) {
        args.push(astTypeArg(type));
      } else {
        p.i = save;
        args.push(astExprArg(parseBinary(p, 8)));
      }
    } else {
      args.push(astExprArg(parseBinary(p, 8)));
    }
    if (isPunct(peek(p), ",")) {
      advance(p);
      const next = peek(p);
      if (isPunct(next, ">") || isPunct(next, ">>") || isPunct(next, ">=") || isPunct(next, ">>=")) break;
      continue;
    }
    break;
  }
  expectCloseAngle(p);
  return args;
}

// ---- expressions -----------------------------------------------------------


function binaryPrecedence(t: Token): number {
  if (t.kind !== T_PUNCT) return 0;
  switch (t.text) {
    case "||": return 1;
    case "&&": return 2;
    case "|": return 3;
    case "^": return 4;
    case "&": return 5;
    case "==":
    case "!=":
    case "<":
    case ">":
    case "<=":
    case ">=": return 6;
    case "<<":
    case ">>": return 7;
    case "+":
    case "-": return 8;
    case "*":
    case "/":
    case "%": return 9;
    default: return 0;
  }
}

function parseExpr(p: Parser): Expr {
  return parseBinary(p, 1);
}

function parseBinary(p: Parser, minPrec: number): Expr {
  let left = parseUnary(p);
  for (;;) {
    const t = peek(p);
    const prec = binaryPrecedence(t);
    if (prec === 0 || prec < minPrec) break;
    advance(p);
    const right = parseBinary(p, prec + 1);
    left = astBinary(posOf(t), t.text, left, right);
  }
  return left;
}

function parseUnary(p: Parser): Expr {
  const t = peek(p);
  if (t.kind === T_PUNCT && (t.text === "-" || t.text === "!" || t.text === "~" || t.text === "*" || t.text === "&")) {
    advance(p);
    const operand = parseUnary(p);
    return astUnary(posOf(t), t.text, operand);
  }
  return parsePostfix(p, parsePrimary(p));
}

function parsePostfix(p: Parser, start: Expr): Expr {
  let e = start;
  for (;;) {
    const t = peek(p);
    if (isPunct(t, ".")) {
      advance(p);
      const name = expectIdent(p);
      e = astMember(posOf(name), e, name.text);
    } else if (isPunct(t, "[")) {
      advance(p);
      const index = parseExpr(p);
      expectPunct(p, "]");
      e = astIndex(posOf(t), e, index);
    } else {
      break;
    }
  }
  return e;
}

function parseCallArgs(p: Parser): Expr[] {
  expectPunct(p, "(");
  const args: Expr[] = [];
  while (!isPunct(peek(p), ")")) {
    args.push(parseExpr(p));
    if (isPunct(peek(p), ",")) advance(p);
    else break;
  }
  expectPunct(p, ")");
  return args;
}

function parsePrimary(p: Parser): Expr {
  const t = peek(p);
  if (t.kind === T_INT) {
    advance(p);
    return astLit(posOf(t), "int", t.value, t.suffix);
  }
  if (t.kind === T_FLOAT) {
    advance(p);
    return astLit(posOf(t), "float", t.value, t.suffix);
  }
  if (t.kind === T_IDENT) {
    if (t.text === "true" || t.text === "false") {
      advance(p);
      return astLit(posOf(t), "bool", t.text === "true" ? 1 : 0, "");
    }
    advance(p);
    const next = peek(p);
    if (isPunct(next, "(")) {
      const args = parseCallArgs(p);
      return astCall(posOf(t), t.text, null, args);
    }
    if (isPunct(next, "<") && isTemplateName(t.text)) {
      const template = parseTemplateArgs(p);
      const args = parseCallArgs(p);
      return astCall(posOf(t), t.text, template, args);
    }
    return astIdent(posOf(t), t.text);
  }
  if (isPunct(t, "(")) {
    advance(p);
    const inner = parseExpr(p);
    expectPunct(p, ")");
    return inner;
  }
  throw syntaxError(posOf(t), "expected expression, found " + describeToken(t));
}


// ---- statements ------------------------------------------------------------

function parseBlock(p: Parser): BlockStmt {
  const open = expectPunct(p, "{");
  const stmts: Stmt[] = [];
  while (!isPunct(peek(p), "}")) {
    if (peek(p).kind === T_EOF) throw syntaxError(posOf(open), "unterminated block");
    const s = parseStatement(p);
    if (s !== null) stmts.push(s);
  }
  expectPunct(p, "}");
  return { kind: "Block", stmts, pos: posOf(open) };
}

function parseDeclStmt(p: Parser): DeclStmt {
  const kw = advance(p);
  const declKind = kw.text as "let" | "var" | "const";
  if (declKind === "var" && isPunct(peek(p), "<")) {
    // var<function>: the only address space allowed on a local.
    advance(p);
    const space = expectIdent(p);
    if (space.text !== "function") throw syntaxError(posOf(space), "local variables can only use the 'function' address space");
    expectCloseAngle(p);
  }
  const name = expectIdent(p);
  let typeExpr: TypeExpr | null = null;
  if (isPunct(peek(p), ":")) {
    advance(p);
    typeExpr = parseTypeExpr(p);
  }
  let init: Expr | null = null;
  if (isPunct(peek(p), "=")) {
    advance(p);
    init = parseExpr(p);
  }
  if (declKind !== "var" && init === null) {
    throw syntaxError(posOf(name), "'" + declKind + "' declaration requires an initializer");
  }
  if (typeExpr === null && init === null) {
    throw syntaxError(posOf(name), "variable declaration needs a type or an initializer");
  }
  return { kind: "Decl", declKind, name: name.text, typeExpr, init, pos: posOf(name), sym: null, ty: null };
}

// A statement that can also appear in a `for` header: no trailing ';'.
function parseSimpleStmt(p: Parser): Stmt {
  const t = peek(p);
  if (t.kind === T_IDENT && (t.text === "var" || t.text === "let" || t.text === "const")) {
    return parseDeclStmt(p);
  }
  if (t.kind === T_IDENT && t.text === "_" && isPunct(peekAt(p, 1), "=")) {
    advance(p);
    advance(p);
    const rhs = parseExpr(p);
    const s: AssignStmt = { kind: "Assign", op: "=", lhs: null, rhs, pos: posOf(t) };
    return s;
  }
  const lhs = parseUnary(p);
  const next = peek(p);
  if (next.kind === T_PUNCT && ASSIGN_OPS.indexOf(next.text) >= 0) {
    advance(p);
    const rhs = parseExpr(p);
    const s: AssignStmt = { kind: "Assign", op: next.text, lhs, rhs, pos: posOf(next) };
    return s;
  }
  if (isPunct(next, "++") || isPunct(next, "--")) {
    advance(p);
    return astIncDec(posOf(next), next.text, lhs);
  }
  if (lhs.kind === "Call") return astCallStmt(lhs);
  throw syntaxError(posOf(next), "expected assignment or function call, found " + describeToken(next));
}

function parseStatement(p: Parser): Stmt | null {
  const t = peek(p);
  if (isPunct(t, ";")) {
    advance(p);
    return null;
  }
  if (isPunct(t, "{")) return parseBlock(p);
  if (t.kind === T_IDENT) {
    switch (t.text) {
      case "if": return parseIf(p);
      case "for": return parseFor(p);
      case "while": {
        advance(p);
        const cond = parseExpr(p);
        const body = parseBlock(p);
        return astWhile(posOf(t), cond, body);
      }
      case "switch": return parseSwitch(p);
      case "loop":
        throw syntaxError(posOf(t), "'loop' statements are not supported yet");
      case "return": {
        advance(p);
        let value: Expr | null = null;
        if (!isPunct(peek(p), ";")) value = parseExpr(p);
        expectPunct(p, ";");
        return astReturn(posOf(t), value);
      }
      case "break":
      case "continue":
      case "discard": {
        advance(p);
        expectPunct(p, ";");
        const kind = t.text === "break" ? "Break" : t.text === "continue" ? "Continue" : "Discard";
        return astSimple(posOf(t), kind);
      }
      case "const_assert":
        throw syntaxError(posOf(t), "'const_assert' is not supported yet");
      default:
        break;
    }
  }
  const s = parseSimpleStmt(p);
  expectPunct(p, ";");
  return s;
}

function parseIf(p: Parser): Stmt {
  const kw = advance(p);
  const cond = parseExpr(p);
  const then = parseBlock(p);
  let elseStmt: Stmt | null = null;
  if (isIdent(peek(p), "else")) {
    advance(p);
    if (isIdent(peek(p), "if")) elseStmt = parseIf(p);
    else elseStmt = parseBlock(p);
  }
  return astIf(posOf(kw), cond, then, elseStmt);
}

function parseFor(p: Parser): Stmt {
  const kw = advance(p);
  expectPunct(p, "(");
  let init: Stmt | null = null;
  if (!isPunct(peek(p), ";")) init = parseSimpleStmt(p);
  expectPunct(p, ";");
  let cond: Expr | null = null;
  if (!isPunct(peek(p), ";")) cond = parseExpr(p);
  expectPunct(p, ";");
  let update: Stmt | null = null;
  if (!isPunct(peek(p), ")")) update = parseSimpleStmt(p);
  expectPunct(p, ")");
  const body = parseBlock(p);
  return astFor(posOf(kw), init, cond, update, body);
}

function parseSwitch(p: Parser): Stmt {
  const kw = advance(p);
  const selector = parseExpr(p);
  expectPunct(p, "{");
  const cases: SwitchCase[] = [];
  while (!isPunct(peek(p), "}")) {
    const t = peek(p);
    const selectors: Expr[] = [];
    let isDefault = false;
    if (isIdent(t, "default")) {
      advance(p);
      isDefault = true;
    } else if (isIdent(t, "case")) {
      advance(p);
      for (;;) {
        if (isIdent(peek(p), "default")) {
          advance(p);
          isDefault = true;
        } else {
          selectors.push(parseExpr(p));
        }
        if (isPunct(peek(p), ",")) {
          advance(p);
          if (isPunct(peek(p), ":") || isPunct(peek(p), "{")) break;
          continue;
        }
        break;
      }
    } else {
      throw syntaxError(posOf(t), "expected 'case' or 'default', found " + describeToken(t));
    }
    if (isPunct(peek(p), ":")) advance(p);
    const body = parseBlock(p);
    cases.push({ selectors, isDefault, body, pos: posOf(t) });
  }
  expectPunct(p, "}");
  return astSwitch(posOf(kw), selector, cases);
}

// ---- declarations ------------------------------------------------------------

function parseStruct(p: Parser): StructDecl {
  advance(p);
  const name = expectIdent(p);
  expectPunct(p, "{");
  const members: StructMemberDecl[] = [];
  while (!isPunct(peek(p), "}")) {
    const attrs = parseAttrs(p);
    const mname = expectIdent(p);
    expectPunct(p, ":");
    const typeExpr = parseTypeExpr(p);
    members.push({ name: mname.text, typeExpr, attrs, pos: posOf(mname) });
    if (isPunct(peek(p), ",")) advance(p);
    else break;
  }
  expectPunct(p, "}");
  return { kind: "Struct", name: name.text, members, pos: posOf(name), ty: null };
}

function parseGlobalVar(p: Parser, attrs: Attr[]): GlobalVarDecl {
  advance(p);
  let addressSpace: GlobalVarDecl["addressSpace"] = "";
  let access: GlobalVarDecl["access"] = "";
  if (isPunct(peek(p), "<")) {
    advance(p);
    const space = expectIdent(p);
    if (
      space.text !== "uniform" &&
      space.text !== "storage" &&
      space.text !== "private" &&
      space.text !== "workgroup" &&
      space.text !== "function"
    ) {
      throw syntaxError(posOf(space), "unknown address space '" + space.text + "'");
    }
    addressSpace = space.text;
    if (isPunct(peek(p), ",")) {
      advance(p);
      const mode = expectIdent(p);
      if (mode.text !== "read" && mode.text !== "write" && mode.text !== "read_write") {
        throw syntaxError(posOf(mode), "unknown access mode '" + mode.text + "'");
      }
      access = mode.text;
    }
    expectCloseAngle(p);
  }
  const name = expectIdent(p);
  expectPunct(p, ":");
  const typeExpr = parseTypeExpr(p);
  let init: Expr | null = null;
  if (isPunct(peek(p), "=")) {
    advance(p);
    init = parseExpr(p);
  }
  expectPunct(p, ";");
  return {
    kind: "GlobalVar",
    name: name.text,
    addressSpace,
    access,
    typeExpr,
    init,
    attrs,
    pos: posOf(name),
    ty: null,
    group: -1,
    binding: -1,
    mangled: name.text,
  };
}

function parseFn(p: Parser, attrs: Attr[]): FnDecl {
  advance(p);
  const name = expectIdent(p);
  expectPunct(p, "(");
  const params: ParamDecl[] = [];
  while (!isPunct(peek(p), ")")) {
    const pattrs = parseAttrs(p);
    const pname = expectIdent(p);
    expectPunct(p, ":");
    const typeExpr = parseTypeExpr(p);
    params.push({ name: pname.text, typeExpr, attrs: pattrs, pos: posOf(pname), ty: null, sym: null });
    if (isPunct(peek(p), ",")) advance(p);
    else break;
  }
  expectPunct(p, ")");
  let returnType: TypeExpr | null = null;
  let returnAttrs: Attr[] = [];
  if (isPunct(peek(p), "->")) {
    advance(p);
    returnAttrs = parseAttrs(p);
    returnType = parseTypeExpr(p);
  }
  const body = parseBlock(p);
  let stage: FnDecl["stage"] = "";
  for (let i = 0; i < attrs.length; i++) {
    const a = attrs[i]!;
    if (a.name === "vertex" || a.name === "fragment" || a.name === "compute") {
      if (stage !== "") throw syntaxError(a.pos, "a function can have only one stage attribute");
      stage = a.name;
    }
  }
  return {
    kind: "Fn",
    name: name.text,
    params,
    returnType,
    returnAttrs,
    attrs,
    body,
    pos: posOf(name),
    stage,
    workgroupSize: [],
    returnTy: null,
    mangled: name.text,
    calls: [],
    usedGlobals: [],
    usesDiscard: false,
    usesFragmentOnly: false,
  };
}

function parseConst(p: Parser): ConstDecl {
  advance(p);
  const name = expectIdent(p);
  let typeExpr: TypeExpr | null = null;
  if (isPunct(peek(p), ":")) {
    advance(p);
    typeExpr = parseTypeExpr(p);
  }
  expectPunct(p, "=");
  const init = parseExpr(p);
  expectPunct(p, ";");
  return { kind: "Const", name: name.text, typeExpr, init, pos: posOf(name), ty: null, constValue: undefined, resolving: false };
}

function parseAlias(p: Parser): AliasDecl {
  advance(p);
  const name = expectIdent(p);
  expectPunct(p, "=");
  const typeExpr = parseTypeExpr(p);
  expectPunct(p, ";");
  return { kind: "Alias", name: name.text, typeExpr, pos: posOf(name) };
}

export function parseWgsl(source: string): ModuleAst {
  const p: Parser = { toks: wgslTokenize(source), i: 0 };
  const decls: Decl[] = [];
  while (peek(p).kind !== T_EOF) {
    if (isPunct(peek(p), ";")) {
      advance(p);
      continue;
    }
    const attrs = parseAttrs(p);
    const t = peek(p);
    if (t.kind !== T_IDENT) throw syntaxError(posOf(t), "expected a declaration, found " + describeToken(t));
    switch (t.text) {
      case "struct": decls.push(parseStruct(p)); break;
      case "alias": decls.push(parseAlias(p)); break;
      case "const": decls.push(parseConst(p)); break;
      case "var": decls.push(parseGlobalVar(p, attrs)); break;
      case "fn": decls.push(parseFn(p, attrs)); break;
      case "override":
        throw syntaxError(posOf(t), "'override' declarations are not supported yet");
      case "const_assert":
        throw syntaxError(posOf(t), "'const_assert' is not supported yet");
      default:
        throw syntaxError(posOf(t), "expected a declaration, found " + describeToken(t));
    }
  }
  return { decls };
}
