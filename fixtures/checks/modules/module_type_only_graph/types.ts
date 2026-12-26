export interface Shape {
  size: number;
}

// This declaration is type-checked, but its module is not a runtime dependency.
export * from "./unused";
