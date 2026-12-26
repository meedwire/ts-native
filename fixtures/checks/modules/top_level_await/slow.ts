import { setTimeout } from "native:timers";
import { log } from "./log.ts";
log("slow starts");
export let state = "before";
await Promise.resolve();
state = "after one";
export const answer: number = await new Promise<number>((resolve) => setTimeout(() => resolve(42), 5));
export function twice(): number { return answer * 2; }
export class Box { constructor(readonly value: number) {} static readonly made = answer + 1; }
log(`slow ends ${state}`);
