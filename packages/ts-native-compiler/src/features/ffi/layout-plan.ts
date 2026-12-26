// `llp64` = Win64: ponteiro de 8 bytes como no LP64, e `long` de 4 bytes. O planejador nao
// tem escalar `long` (os inteiros tem largura explicita: u32/i64...), entao as metricas
// coincidem e o id so documenta o alvo da estrutura.
export type FfiLayoutAbiId = "lp64" | "llp64";

export interface FfiLayoutAbi {
  id: FfiLayoutAbiId;
  pointerSize: number;
  pointerAlign: number;
  littleEndian: boolean;
}

export const DEFAULT_FFI_LAYOUT_ABI: FfiLayoutAbi = Object.freeze({
  id: "lp64",
  pointerSize: 8,
  pointerAlign: 8,
  littleEndian: true,
});

export const WIN64_FFI_LAYOUT_ABI: FfiLayoutAbi = Object.freeze({
  id: "llp64",
  pointerSize: 8,
  pointerAlign: 8,
  littleEndian: true,
});

export type FfiScalarKind =
  | "bool"
  | "u8"
  | "u16"
  | "u32"
  | "i8"
  | "i16"
  | "i32"
  | "i64"
  | "u64"
  | "usize"
  | "isize"
  | "ptr"
  | "opaque"
  | "voidptr"
  | "f32"
  | "f64";

export interface FfiScalarLayout {
  kind: "scalar";
  scalar: FfiScalarKind;
}

export type FfiPointerSemantic = "raw" | "utf8" | "opaque" | "void";

export interface FfiPointerLayout {
  kind: "pointer";
  semantic: FfiPointerSemantic;
  to?: FfiLayout;
}

export interface FfiStructField {
  name: string;
  type: FfiLayout;
}

export interface FfiStructLayout {
  kind: "struct";
  name?: string;
  fields: readonly FfiStructField[];
}

export interface FfiArrayLayout {
  kind: "array";
  element: FfiLayout;
  length: number;
}

export type FfiLayout =
  | FfiScalarLayout
  | FfiPointerLayout
  | FfiStructLayout
  | FfiArrayLayout;

export interface PlannedFfiScalarLayout {
  kind: "scalar";
  scalar: FfiScalarKind;
  size: number;
  align: number;
}

export interface PlannedFfiPointerLayout {
  kind: "pointer";
  semantic: FfiPointerSemantic;
  size: number;
  align: number;
  to?: PlannedFfiLayout;
}

export interface PlannedFfiStructField extends FfiStructField {
  offset: number;
  layout: PlannedFfiLayout;
}

export interface PlannedFfiStructLayout {
  kind: "struct";
  name?: string;
  size: number;
  align: number;
  fields: readonly PlannedFfiStructField[];
}

export interface PlannedFfiArrayLayout {
  kind: "array";
  length: number;
  size: number;
  align: number;
  stride: number;
  element: PlannedFfiLayout;
}

export type PlannedFfiLayout =
  | PlannedFfiScalarLayout
  | PlannedFfiPointerLayout
  | PlannedFfiStructLayout
  | PlannedFfiArrayLayout;

function alignTo(value: number, alignment: number): number {
  const remainder = value % alignment;
  return remainder === 0 ? value : value + (alignment - remainder);
}

function scalarMetrics(
  scalar: FfiScalarKind,
  abi: FfiLayoutAbi,
): { size: number; align: number } {
  switch (scalar) {
    case "bool":
    case "u8":
    case "i8":
      return { size: 1, align: 1 };
    case "u16":
    case "i16":
      return { size: 2, align: 2 };
    case "u32":
    case "i32":
    case "f32":
      return { size: 4, align: 4 };
    case "i64":
    case "u64":
    case "usize":
    case "isize":
    case "ptr":
    case "opaque":
    case "voidptr":
      return { size: abi.pointerSize, align: abi.pointerAlign };
    case "f64":
      return { size: abi.pointerSize, align: abi.pointerAlign };
  }
}

function assertFieldName(name: string, seen: Set<string>): void {
  if (name.length === 0) {
    throw new Error("[ffi-layout] struct field name must be non-empty");
  }
  if (seen.has(name)) {
    throw new Error(`[ffi-layout] duplicate struct field: ${name}`);
  }
  seen.add(name);
}

export function createFfiScalarLayout(scalar: FfiScalarKind): FfiScalarLayout {
  return { kind: "scalar", scalar };
}

export function createFfiPointerLayout(
  semantic: FfiPointerSemantic,
  to?: FfiLayout,
): FfiPointerLayout {
  return { kind: "pointer", semantic, to };
}

export function createFfiStructLayout(
  fields: readonly FfiStructField[],
  name?: string,
): FfiStructLayout {
  return { kind: "struct", name, fields };
}

export function createFfiArrayLayout(
  element: FfiLayout,
  length: number,
): FfiArrayLayout {
  return { kind: "array", element, length };
}

export function describeFfiLayout(layout: FfiLayout): string {
  switch (layout.kind) {
    case "scalar":
      return layout.scalar;
    case "pointer":
      switch (layout.semantic) {
        case "utf8":
          return "utf8";
        case "opaque":
          return "opaque";
        case "void":
          return "voidptr";
        case "raw":
          return layout.to
            ? `ptr<${describeFfiLayout(layout.to)}>`
            : "ptr";
      }
    case "array":
      return `[${describeFfiLayout(layout.element)};${layout.length}]`;
    case "struct":
      return `struct{${layout.fields
        .map((field) => `${field.name}:${describeFfiLayout(field.type)}`)
        .join(",")}}`;
  }
}

export function planFfiLayout(
  layout: FfiLayout,
  abi: FfiLayoutAbi = DEFAULT_FFI_LAYOUT_ABI,
): PlannedFfiLayout {
  switch (layout.kind) {
    case "scalar": {
      const metrics = scalarMetrics(layout.scalar, abi);
      return {
        kind: "scalar",
        scalar: layout.scalar,
        size: metrics.size,
        align: metrics.align,
      };
    }
    case "pointer":
      return {
        kind: "pointer",
        semantic: layout.semantic,
        size: abi.pointerSize,
        align: abi.pointerAlign,
        to: layout.to ? planFfiLayout(layout.to, abi) : undefined,
      };
    case "array": {
      if (!Number.isInteger(layout.length) || layout.length < 0) {
        throw new Error(
          `[ffi-layout] array length must be integer >= 0, got ${layout.length}`,
        );
      }
      const element = planFfiLayout(layout.element, abi);
      return {
        kind: "array",
        length: layout.length,
        size: element.size * layout.length,
        align: element.align,
        stride: element.size,
        element,
      };
    }
    case "struct": {
      if (layout.fields.length === 0) {
        throw new Error("[ffi-layout] empty structs are not supported");
      }
      const seen = new Set<string>();
      const fields: PlannedFfiStructField[] = [];
      let offset = 0;
      let structAlign = 1;
      for (const field of layout.fields) {
        assertFieldName(field.name, seen);
        const planned = planFfiLayout(field.type, abi);
        offset = alignTo(offset, planned.align);
        fields.push({
          name: field.name,
          type: field.type,
          offset,
          layout: planned,
        });
        offset += planned.size;
        structAlign = Math.max(structAlign, planned.align);
      }
      return {
        kind: "struct",
        name: layout.name,
        size: alignTo(offset, structAlign),
        align: structAlign,
        fields,
      };
    }
  }
}
