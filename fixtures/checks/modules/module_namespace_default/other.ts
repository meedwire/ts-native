// The same local name for another thing.
import Shapes from "./library.ts";
export function twice(shape: Shapes.Shape): number { return Shapes.area(shape) * 2; }
