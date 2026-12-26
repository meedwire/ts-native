import {
  DEFAULT_FFI_LAYOUT_ABI,
  WIN64_FFI_LAYOUT_ABI,
  type FfiArrayLayout,
  type FfiLayout,
  type FfiLayoutAbi,
  type FfiPointerLayout,
  type FfiScalarKind,
  type FfiStructLayout,
  type PlannedFfiLayout,
  createFfiArrayLayout,
  createFfiPointerLayout,
  createFfiScalarLayout,
  createFfiStructLayout,
  describeFfiLayout,
  planFfiLayout,
} from "./layout-plan.ts";

export {
  DEFAULT_FFI_LAYOUT_ABI,
  WIN64_FFI_LAYOUT_ABI,
  createFfiArrayLayout,
  createFfiPointerLayout,
  createFfiScalarLayout,
  createFfiStructLayout,
  describeFfiLayout,
  planFfiLayout,
};

export type {
  FfiArrayLayout,
  FfiLayout,
  FfiLayoutAbi,
  FfiPointerLayout,
  FfiScalarKind,
  FfiStructLayout,
  PlannedFfiLayout,
};

export interface ForeignVarPlan {
  symbol: string;
  layout: PlannedFfiLayout;
  accessKind: "direct-value" | "borrowed-address";
}

export function scalar(scalarKind: FfiScalarKind): FfiLayout {
  return createFfiScalarLayout(scalarKind);
}

export function pointer(to?: FfiLayout): FfiPointerLayout {
  return createFfiPointerLayout("raw", to);
}

export function utf8(): FfiPointerLayout {
  return createFfiPointerLayout("utf8");
}

export function opaque(): FfiPointerLayout {
  return createFfiPointerLayout("opaque");
}

export function voidptr(): FfiPointerLayout {
  return createFfiPointerLayout("void");
}

export function struct(
  fields: FfiStructLayout["fields"],
  name?: string,
): FfiStructLayout {
  return createFfiStructLayout(fields, name);
}

export function array(element: FfiLayout, length: number): FfiArrayLayout {
  return createFfiArrayLayout(element, length);
}

export function planForeignVar(
  symbol: string,
  layout: FfiLayout,
  abi: FfiLayoutAbi = DEFAULT_FFI_LAYOUT_ABI,
): ForeignVarPlan {
  const planned = planFfiLayout(layout, abi);
  return {
    symbol,
    layout: planned,
    accessKind:
      planned.kind === "scalar" || planned.kind === "pointer"
        ? "direct-value"
        : "borrowed-address",
  };
}
