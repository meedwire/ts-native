// A value for everything inside a provider. Who reads it runs again when it changes, and only who reads it.
import { newCell, readCell, writeCell, type ValueCell } from "@meedwire/ts-native-ui";
import { addHook, Hook, instanceNow, nextHook, readsProvider, type Instance } from "./instance.ts";
import { sameValue } from "./same.ts";
import { group, type FC, type ReactNode } from "./types.ts";

export interface ProviderProps<T> { value: T; children?: ReactNode }
export interface ConsumerProps<T> { children: (value: T) => ReactNode }
export interface Context<T> {
  readonly Provider: FC<ProviderProps<T>>;
  readonly Consumer: FC<ConsumerProps<T>>;
  displayName?: string;
  // What it gives outside of a provider.
  readonly fallback: T;
}
class ProviderHook<T> extends Hook {
  readonly name = "Provider";
  readonly context: Context<T>;
  readonly cell: ValueCell<T>;
  // How many values it had.
  turn = 1;
  constructor(context: Context<T>, value: T) { super(); this.context = context; this.cell = newCell(value); }
}
export function createContext<T>(fallback: T): Context<T> {
  const context: Context<T> = {
    Provider: (props) => { provide(context, props.value); return group(props.children); },
    Consumer: (props) => group(props.children(useContext(context))),
    displayName: undefined,
    fallback,
  };
  return context;
}
function provide<T>(context: Context<T>, value: T): void {
  const old = nextHook("Provider");
  if (!(old instanceof ProviderHook)) { addHook(new ProviderHook(context, value)); return; }
  if (sameValue(old.cell.value, value)) return;
  old.turn += 1;
  writeCell(old.cell, value);
}
function providerOf<T>(context: Context<T>, instance: Instance): ProviderHook<T> | undefined {
  for (let at = instance.outer; at !== undefined; at = at.outer) {
    const hook = at.first;
    if (hook instanceof ProviderHook && hook.context === context) return hook;
  }
  return undefined;
}
// The only one that can be in an if.
export function useContext<T>(context: Context<T>): T {
  const instance = instanceNow("useContext"), provider = providerOf(context, instance);
  if (provider === undefined) return context.fallback;
  readsProvider(provider, provider.turn);
  return readCell(provider.cell);
}
