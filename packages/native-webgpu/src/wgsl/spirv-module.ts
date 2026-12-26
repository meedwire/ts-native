// SPIR-V binary builder: ids, the sections of a module in their required order,
// interned types and constants. The WGSL writer (spirv.ts) only talks to this.
//
// Words are plain numbers in 0..2^32-1; the module is turned into a word list only at
// the end. Written in the subset ntsc compiles (plain functions, no classes).
import { f32round } from "./f32.ts";

// ---- opcodes, storage classes, decorations (SPIR-V 1.0 numbering) -------------------------

export const OP_EXT_INST_IMPORT = 11;
export const OP_EXT_INST = 12;
export const OP_MEMORY_MODEL = 14;
export const OP_ENTRY_POINT = 15;
export const OP_EXECUTION_MODE = 16;
export const OP_CAPABILITY = 17;
export const OP_TYPE_VOID = 19;
export const OP_TYPE_BOOL = 20;
export const OP_TYPE_INT = 21;
export const OP_TYPE_FLOAT = 22;
export const OP_TYPE_VECTOR = 23;
export const OP_TYPE_MATRIX = 24;
export const OP_TYPE_IMAGE = 25;
export const OP_TYPE_SAMPLER = 26;
export const OP_TYPE_SAMPLED_IMAGE = 27;
export const OP_TYPE_ARRAY = 28;
export const OP_TYPE_STRUCT = 30;
export const OP_TYPE_POINTER = 32;
export const OP_TYPE_FUNCTION = 33;
export const OP_CONSTANT_TRUE = 41;
export const OP_CONSTANT_FALSE = 42;
export const OP_CONSTANT = 43;
export const OP_CONSTANT_COMPOSITE = 44;
export const OP_CONSTANT_NULL = 46;
export const OP_FUNCTION = 54;
export const OP_FUNCTION_PARAMETER = 55;
export const OP_FUNCTION_END = 56;
export const OP_FUNCTION_CALL = 57;
export const OP_VARIABLE = 59;
export const OP_LOAD = 61;
export const OP_STORE = 62;
export const OP_ACCESS_CHAIN = 65;
export const OP_DECORATE = 71;
export const OP_MEMBER_DECORATE = 72;
export const OP_VECTOR_EXTRACT_DYNAMIC = 77;
export const OP_VECTOR_SHUFFLE = 79;
export const OP_COMPOSITE_CONSTRUCT = 80;
export const OP_COMPOSITE_EXTRACT = 81;
export const OP_TRANSPOSE = 84;
export const OP_SAMPLED_IMAGE = 86;
export const OP_IMAGE_SAMPLE_IMPLICIT_LOD = 87;
export const OP_IMAGE_SAMPLE_EXPLICIT_LOD = 88;
export const OP_IMAGE_FETCH = 95;
export const OP_IMAGE_QUERY_SIZE_LOD = 103;
export const OP_IMAGE_QUERY_LEVELS = 106;
export const OP_CONVERT_F_TO_U = 109;
export const OP_CONVERT_F_TO_S = 110;
export const OP_CONVERT_S_TO_F = 111;
export const OP_CONVERT_U_TO_F = 112;
export const OP_BITCAST = 124;
export const OP_S_NEGATE = 126;
export const OP_F_NEGATE = 127;
export const OP_I_ADD = 128;
export const OP_F_ADD = 129;
export const OP_I_SUB = 130;
export const OP_F_SUB = 131;
export const OP_I_MUL = 132;
export const OP_F_MUL = 133;
export const OP_U_DIV = 134;
export const OP_S_DIV = 135;
export const OP_F_DIV = 136;
export const OP_U_MOD = 137;
export const OP_S_REM = 138;
export const OP_F_REM = 140;
export const OP_VECTOR_TIMES_SCALAR = 142;
export const OP_MATRIX_TIMES_SCALAR = 143;
export const OP_VECTOR_TIMES_MATRIX = 144;
export const OP_MATRIX_TIMES_VECTOR = 145;
export const OP_MATRIX_TIMES_MATRIX = 146;
export const OP_DOT = 148;
export const OP_ANY = 154;
export const OP_ALL = 155;
export const OP_LOGICAL_EQUAL = 164;
export const OP_LOGICAL_NOT_EQUAL = 165;
export const OP_LOGICAL_OR = 166;
export const OP_LOGICAL_AND = 167;
export const OP_LOGICAL_NOT = 168;
export const OP_SELECT = 169;
export const OP_I_EQUAL = 170;
export const OP_I_NOT_EQUAL = 171;
export const OP_U_GREATER_THAN = 172;
export const OP_S_GREATER_THAN = 173;
export const OP_U_GREATER_THAN_EQUAL = 174;
export const OP_S_GREATER_THAN_EQUAL = 175;
export const OP_U_LESS_THAN = 176;
export const OP_S_LESS_THAN = 177;
export const OP_U_LESS_THAN_EQUAL = 178;
export const OP_S_LESS_THAN_EQUAL = 179;
export const OP_F_ORD_EQUAL = 180;
export const OP_F_UNORD_NOT_EQUAL = 183;
export const OP_F_ORD_LESS_THAN = 184;
export const OP_F_ORD_GREATER_THAN = 186;
export const OP_F_ORD_LESS_THAN_EQUAL = 188;
export const OP_F_ORD_GREATER_THAN_EQUAL = 190;
export const OP_SHIFT_RIGHT_LOGICAL = 194;
export const OP_SHIFT_RIGHT_ARITHMETIC = 195;
export const OP_SHIFT_LEFT_LOGICAL = 196;
export const OP_BITWISE_OR = 197;
export const OP_BITWISE_XOR = 198;
export const OP_BITWISE_AND = 199;
export const OP_NOT = 200;
export const OP_BIT_REVERSE = 204;
export const OP_BIT_COUNT = 205;
export const OP_DPDX = 207;
export const OP_DPDY = 208;
export const OP_FWIDTH = 209;
export const OP_DPDX_FINE = 210;
export const OP_DPDY_FINE = 211;
export const OP_FWIDTH_FINE = 212;
export const OP_DPDX_COARSE = 213;
export const OP_DPDY_COARSE = 214;
export const OP_FWIDTH_COARSE = 215;
export const OP_PHI = 245;
export const OP_LOOP_MERGE = 246;
export const OP_SELECTION_MERGE = 247;
export const OP_LABEL = 248;
export const OP_BRANCH = 249;
export const OP_BRANCH_CONDITIONAL = 250;
export const OP_SWITCH = 251;
export const OP_KILL = 252;
export const OP_RETURN = 253;
export const OP_RETURN_VALUE = 254;
export const OP_UNREACHABLE = 255;
export const OP_NAME = 5;
export const OP_MEMBER_NAME = 6;

export const SC_UNIFORM_CONSTANT = 0;
export const SC_INPUT = 1;
export const SC_UNIFORM = 2;
export const SC_OUTPUT = 3;
export const SC_PRIVATE = 6;
export const SC_FUNCTION = 7;

export const DEC_BLOCK = 2;
export const DEC_COL_MAJOR = 5;
export const DEC_ARRAY_STRIDE = 6;
export const DEC_MATRIX_STRIDE = 7;
export const DEC_BUILTIN = 11;
export const DEC_NO_PERSPECTIVE = 13;
export const DEC_FLAT = 14;
export const DEC_CENTROID = 16;
export const DEC_SAMPLE = 17;
export const DEC_LOCATION = 30;
export const DEC_BINDING = 33;
export const DEC_DESCRIPTOR_SET = 34;
export const DEC_OFFSET = 35;

export const CAP_MATRIX = 0;
export const CAP_SHADER = 1;
export const CAP_SAMPLE_RATE_SHADING = 35;
export const CAP_SAMPLED_1D = 43;
export const CAP_IMAGE_QUERY = 50;
export const CAP_DERIVATIVE_CONTROL = 51;

export const EXEC_VERTEX = 0;
export const EXEC_FRAGMENT = 4;
export const MODE_ORIGIN_UPPER_LEFT = 7;
export const MODE_DEPTH_REPLACING = 12;

// ---- module ------------------------------------------------------------------------------

export interface SpvModule {
  nextId: number;
  capabilities: number[];
  glslId: number;
  entryPointWords: number[];
  execModeWords: number[];
  nameWords: number[];
  annotWords: number[];
  declWords: number[];
  funcWords: number[];
  typeKeys: string[];
  typeIds: number[];
}

export function spvNewModule(): SpvModule {
  const m: SpvModule = {
    nextId: 1,
    capabilities: [],
    glslId: 0,
    entryPointWords: [],
    execModeWords: [],
    nameWords: [],
    annotWords: [],
    declWords: [],
    funcWords: [],
    typeKeys: [],
    typeIds: [],
  };
  return m;
}

export function spvNewId(m: SpvModule): number {
  const id = m.nextId;
  m.nextId = id + 1;
  return id;
}

export function spvCapability(m: SpvModule, cap: number): void {
  if (m.capabilities.indexOf(cap) < 0) m.capabilities.push(cap);
}

// One instruction: word count in the high half of the first word.
export function spvInst(out: number[], op: number, operands: number[]): void {
  out.push((operands.length + 1) * 65536 + op);
  for (let i = 0; i < operands.length; i++) out.push(operands[i]!);
}

// A literal string: UTF-8 bytes, little endian, zero terminated, padded to a word.
export function spvString(s: string): number[] {
  const bytes: number[] = [];
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c < 128) {
      bytes.push(c);
    } else if (c < 2048) {
      bytes.push(192 + Math.floor(c / 64));
      bytes.push(128 + (c % 64));
    } else {
      bytes.push(224 + Math.floor(c / 4096));
      bytes.push(128 + (Math.floor(c / 64) % 64));
      bytes.push(128 + (c % 64));
    }
  }
  bytes.push(0);
  while (bytes.length % 4 !== 0) bytes.push(0);
  const words: number[] = [];
  for (let i = 0; i < bytes.length; i += 4) {
    words.push(bytes[i]! + bytes[i + 1]! * 256 + bytes[i + 2]! * 65536 + bytes[i + 3]! * 16777216);
  }
  return words;
}

export function spvName(m: SpvModule, id: number, name: string): void {
  const ops: number[] = [id];
  const s = spvString(name);
  for (let i = 0; i < s.length; i++) ops.push(s[i]!);
  spvInst(m.nameWords, OP_NAME, ops);
}

export function spvMemberName(m: SpvModule, id: number, member: number, name: string): void {
  const ops: number[] = [id, member];
  const s = spvString(name);
  for (let i = 0; i < s.length; i++) ops.push(s[i]!);
  spvInst(m.nameWords, OP_MEMBER_NAME, ops);
}

export function spvDecorate(m: SpvModule, id: number, decoration: number, operands: number[]): void {
  const ops: number[] = [id, decoration];
  for (let i = 0; i < operands.length; i++) ops.push(operands[i]!);
  spvInst(m.annotWords, OP_DECORATE, ops);
}

export function spvMemberDecorate(m: SpvModule, id: number, member: number, decoration: number, operands: number[]): void {
  const ops: number[] = [id, member, decoration];
  for (let i = 0; i < operands.length; i++) ops.push(operands[i]!);
  spvInst(m.annotWords, OP_MEMBER_DECORATE, ops);
}

export function spvGlslImport(m: SpvModule): number {
  if (m.glslId === 0) m.glslId = spvNewId(m);
  return m.glslId;
}

// ---- interned declarations ------------------------------------------------------------------

function internedId(m: SpvModule, key: string): number {
  const i = m.typeKeys.indexOf(key);
  return i < 0 ? 0 : m.typeIds[i]!;
}

function remember(m: SpvModule, key: string, id: number): number {
  m.typeKeys.push(key);
  m.typeIds.push(id);
  return id;
}

// An id for a declaration `key`, creating it with `build` (which writes into declWords).
function declare(m: SpvModule, key: string, op: number, operands: number[]): number {
  const found = internedId(m, key);
  if (found !== 0) return found;
  const id = spvNewId(m);
  const all: number[] = [id];
  for (let i = 0; i < operands.length; i++) all.push(operands[i]!);
  spvInst(m.declWords, op, all);
  return remember(m, key, id);
}

// Constants name their type first and the result id second.
function declareConstant(m: SpvModule, key: string, op: number, ty: number, operands: number[]): number {
  const found = internedId(m, key);
  if (found !== 0) return found;
  const id = spvNewId(m);
  const all: number[] = [ty, id];
  for (let i = 0; i < operands.length; i++) all.push(operands[i]!);
  spvInst(m.declWords, op, all);
  return remember(m, key, id);
}

export function spvTypeVoid(m: SpvModule): number {
  return declare(m, "void", OP_TYPE_VOID, []);
}
export function spvTypeBool(m: SpvModule): number {
  return declare(m, "bool", OP_TYPE_BOOL, []);
}
export function spvTypeInt(m: SpvModule, signed: boolean): number {
  return declare(m, signed ? "i32" : "u32", OP_TYPE_INT, [32, signed ? 1 : 0]);
}
export function spvTypeFloat(m: SpvModule): number {
  return declare(m, "f32", OP_TYPE_FLOAT, [32]);
}
export function spvTypeVector(m: SpvModule, component: number, count: number): number {
  return declare(m, "vec:" + component + ":" + count, OP_TYPE_VECTOR, [component, count]);
}
export function spvTypeMatrix(m: SpvModule, column: number, columns: number): number {
  return declare(m, "mat:" + column + ":" + columns, OP_TYPE_MATRIX, [column, columns]);
}
export function spvTypePointer(m: SpvModule, storage: number, pointee: number): number {
  return declare(m, "ptr:" + storage + ":" + pointee, OP_TYPE_POINTER, [storage, pointee]);
}
export function spvTypeArray(m: SpvModule, element: number, lengthId: number, key: string): number {
  return declare(m, "arr:" + key + ":" + element + ":" + lengthId, OP_TYPE_ARRAY, [element, lengthId]);
}
export function spvTypeFunction(m: SpvModule, ret: number, params: number[]): number {
  const ops: number[] = [ret];
  let key = "fn:" + ret;
  for (let i = 0; i < params.length; i++) {
    ops.push(params[i]!);
    key += ":" + params[i]!;
  }
  return declare(m, key, OP_TYPE_FUNCTION, ops);
}
export function spvTypeSampler(m: SpvModule): number {
  return declare(m, "sampler", OP_TYPE_SAMPLER, []);
}
export function spvTypeImage(m: SpvModule, sampled: number, dim: number, arrayed: boolean): number {
  return declare(m, "img:" + sampled + ":" + dim + ":" + (arrayed ? 1 : 0), OP_TYPE_IMAGE, [sampled, dim, 0, arrayed ? 1 : 0, 0, 1, 0]);
}
export function spvTypeSampledImage(m: SpvModule, image: number): number {
  return declare(m, "simg:" + image, OP_TYPE_SAMPLED_IMAGE, [image]);
}

// A struct is identified by `key` (its name plus whether it carries host layout), not by
// its members: two structs with the same members stay distinct types.
export function spvTypeStruct(m: SpvModule, key: string, members: number[]): { id: number; fresh: boolean } {
  const found = internedId(m, "struct:" + key);
  if (found !== 0) return { id: found, fresh: false };
  const id = spvNewId(m);
  const ops: number[] = [id];
  for (let i = 0; i < members.length; i++) ops.push(members[i]!);
  spvInst(m.declWords, OP_TYPE_STRUCT, ops);
  remember(m, "struct:" + key, id);
  return { id, fresh: true };
}

export function spvConstBool(m: SpvModule, boolTy: number, value: boolean): number {
  return declareConstant(m, value ? "true" : "false", value ? OP_CONSTANT_TRUE : OP_CONSTANT_FALSE, boolTy, []);
}

export function spvConstU32(m: SpvModule, u32Ty: number, value: number): number {
  return declareConstant(m, "cu:" + value, OP_CONSTANT, u32Ty, [value]);
}

export function spvConstI32(m: SpvModule, i32Ty: number, value: number): number {
  const word = value < 0 ? value + 4294967296 : value;
  return declareConstant(m, "ci:" + word, OP_CONSTANT, i32Ty, [word]);
}

export function spvConstNull(m: SpvModule, ty: number): number {
  return declareConstant(m, "null:" + ty, OP_CONSTANT_NULL, ty, []);
}

export function spvConstComposite(m: SpvModule, ty: number, parts: number[]): number {
  let key = "cc:" + ty;
  for (let i = 0; i < parts.length; i++) key += ":" + parts[i]!;
  return declareConstant(m, key, OP_CONSTANT_COMPOSITE, ty, parts);
}

function pow2(e: number): number {
  let r = 1;
  if (e >= 0) {
    for (let i = 0; i < e; i++) r *= 2;
  } else {
    for (let i = 0; i < -e; i++) r /= 2;
  }
  return r;
}

// The IEEE-754 binary32 bit pattern of `x` (rounded to f32 first), as a number in 0..2^32-1.
export function spvF32Bits(x: number): number {
  const f = f32round(x);
  if (f !== f) return 2143289344;
  const negative = f < 0 || (f === 0 && 1 / f < 0);
  const sign = negative ? 2147483648 : 0;
  const a = negative ? -f : f;
  if (a === 0) return sign;
  if (a === Infinity) return sign + 2139095040;
  let e = 0;
  while (a >= pow2(e + 1)) e++;
  while (a < pow2(e)) e--;
  if (e < -126) return sign + a / pow2(-149);
  const mantissa = (a / pow2(e) - 1) * 8388608;
  return sign + (e + 127) * 8388608 + mantissa;
}

export function spvConstF32(m: SpvModule, f32Ty: number, value: number): number {
  const bits = spvF32Bits(value);
  return declareConstant(m, "cf:" + bits, OP_CONSTANT, f32Ty, [bits]);
}

// A global variable (Input/Output/Uniform/UniformConstant/Private) in the declaration section.
export function spvGlobalVariable(m: SpvModule, pointerTy: number, storage: number): number {
  const id = spvNewId(m);
  spvInst(m.declWords, OP_VARIABLE, [pointerTy, id, storage]);
  return id;
}

// ---- serialization --------------------------------------------------------------------------

export function spvFinish(m: SpvModule, memoryModelAddressing: number): number[] {
  const out: number[] = [];
  out.push(119734787); // magic
  out.push(65536); // version 1.0
  out.push(0); // generator
  out.push(m.nextId); // bound
  out.push(0); // schema
  const caps = m.capabilities.slice();
  caps.sort((a, b) => a - b);
  for (let i = 0; i < caps.length; i++) spvInst(out, OP_CAPABILITY, [caps[i]!]);
  if (m.glslId !== 0) {
    const ops: number[] = [m.glslId];
    const s = spvString("GLSL.std.450");
    for (let i = 0; i < s.length; i++) ops.push(s[i]!);
    spvInst(out, OP_EXT_INST_IMPORT, ops);
  }
  spvInst(out, OP_MEMORY_MODEL, [memoryModelAddressing, 1]);
  for (let i = 0; i < m.entryPointWords.length; i++) out.push(m.entryPointWords[i]!);
  for (let i = 0; i < m.execModeWords.length; i++) out.push(m.execModeWords[i]!);
  for (let i = 0; i < m.nameWords.length; i++) out.push(m.nameWords[i]!);
  for (let i = 0; i < m.annotWords.length; i++) out.push(m.annotWords[i]!);
  for (let i = 0; i < m.declWords.length; i++) out.push(m.declWords[i]!);
  for (let i = 0; i < m.funcWords.length; i++) out.push(m.funcWords[i]!);
  return out;
}
