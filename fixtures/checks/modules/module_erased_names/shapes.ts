import { console } from "native:console";

export interface Item { id: number; name: string }
export type Kind = "store" | "none";
export class Store { size = 3; }

console.log("SHAPES_RAN");
