import { tools } from "./toplevel_collision_destructured_a";

const { label, first: total, inner: { head, tail = "none" }, list: [, second, ...others] } = tools;
export const { kept, missing = "default" }: { kept: string; missing?: string } = { kept: "kept-b" };
export const shape = { label: label("shape"), head };

export function describe(): string {
  const first = "local";
  return [label("b"), total("Rui Paz"), head, tail, second, others.length, missing, first].join(" ");
}
