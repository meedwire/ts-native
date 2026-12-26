// What a backend needs to know about a compiled module without re-reading the
// source: stage inputs/outputs and resources per entry point.
import type { Type } from "./types.ts";

export interface IoInfo {
  // Variable (or struct member) name in the source.
  name: string;
  type: Type;
  // -1 when the value is a builtin.
  location: number;
  builtin: string;
  interpolation: string;
  sampling: string;
}

export type ResourceKind = "uniform-buffer" | "texture" | "sampler" | "comparison-sampler";

export interface ResourceInfo {
  name: string;
  group: number;
  binding: number;
  kind: ResourceKind;
  type: Type;
  // Slot in the target API's argument table (Metal: buffer/texture/sampler index).
  slot: number;
  // Uniform buffers: size of the bound type in bytes.
  byteSize: number;
}

export interface EntryPointInfo {
  name: string;
  // Name of the generated function in the target language.
  targetName: string;
  stage: "vertex" | "fragment" | "compute";
  inputs: IoInfo[];
  outputs: IoInfo[];
  resources: ResourceInfo[];
}

// Explicit slot assignment for (group, binding) pairs. The backend derives it
// from the pipeline layout so both stages of a pipeline agree.
export interface BindingSlot {
  group: number;
  binding: number;
  buffer: number;
  texture: number;
  sampler: number;
}
