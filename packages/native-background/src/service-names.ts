// The name of each class that is a service.
import { Map } from "native:map";
import type { ServiceEntry } from "./service-run.ts";

const names = new Map<object, string>(), entries = new Map<string, ServiceEntry>();

export function keepService(made: object, name: string, entry: ServiceEntry): void {
  if (name === "") throw new Error("native-background: a name is needed, and it stays the same in every version of the app");
  if (entries.has(name)) throw new Error("native-background: \"" + name + "\" is registered twice");
  names.set(made, name);
  entries.set(name, entry);
}
export function serviceName(made: object): string {
  const name = names.get(made);
  if (name === undefined) throw new Error("native-background: this class was not given to registerBackground");
  return name;
}
export function serviceOf(name: string): ServiceEntry | undefined { return entries.get(name); }
export function serviceNames(): string[] { return [...entries.keys()]; }
