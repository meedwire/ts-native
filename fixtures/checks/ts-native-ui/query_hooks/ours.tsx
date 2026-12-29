// What the hooks of queries do that is only of here: the focus is whether the person can see the app, and a component without a provider says so.
import { memo, useEffect, useRef, useState } from "react";
import { focusManager, QueryClient, QueryClientProvider, useMutation, useQuery, useQueryClient, type UseMutateFunction } from "@tanstack/react-query";
import { __ntui_set_visible, signal } from "@meedwire/ts-native-ui";
import { openPage, print, type Page } from "./page.tsx";

let asked = 0, runs = 0;
const token = signal("a");
const Time = memo(function Time() {
  const { data } = useQuery({ queryKey: ["time"], queryFn: async () => { asked += 1; return `${token.get()}${asked}`; } });
  runs += 1;
  return <p>{data ?? "-"}</p>;
});
function told(name: string, page: Page): void { print(`${name}: asked ${asked}, ran ${runs} | ${page.texts()}`); }
async function visible(): Promise<void> {
  const client = new QueryClient(), page = await openPage(() => <QueryClientProvider client={client}><Time /></QueryClientProvider>);
  told("open", page);
  await page.change(() => __ntui_set_visible(false));
  told(`hidden ${focusManager.isFocused()}`, page);
  await page.change(() => __ntui_set_visible(true));
  told(`back ${focusManager.isFocused()}`, page);
  // The request read it, and no component did.
  await page.change(() => token.set("b"));
  told("read by the request", page);
  await page.close();
  await page.change(() => { __ntui_set_visible(false); __ntui_set_visible(true); });
  print(`closed: asked ${asked}, watched ${client.getQueryCache().getAll().filter((query) => query.getObserversCount() > 0).length}`);
}

// The functions are the same in each run, so an effect may depend on them.
function Saves() {
  const [count, setCount] = useState(0), { mutate, mutateAsync, reset } = useMutation({ mutationFn: async (value: number) => value + count });
  const first = useRef<UseMutateFunction<number, Error, number> | undefined>(undefined), effects = useRef(0);
  first.current ??= mutate;
  useEffect(() => { effects.current += 1; }, [mutate, mutateAsync, reset]);
  return <div><button id="more" onClick={() => setCount(count + 1)}>more</button><p>{`${count} ${first.current === mutate} ${effects.current}`}</p></div>;
}
async function same(): Promise<void> {
  const client = new QueryClient(), page = await openPage(() => <QueryClientProvider client={client}><Saves /></QueryClientProvider>);
  await page.click("more");
  await page.click("more");
  print(`same functions: ${page.texts()}`);
  await page.close();
}
function Lost() { return <p>{useQueryClient().isFetching()}</p>; }
async function lost(): Promise<void> {
  try {
    await openPage(() => <Lost />);
    print("lost: shown");
  } catch (error) {
    print(`lost: ${error instanceof Error ? error.message : "?"}`);
  }
}
await visible();
await same();
await lost();
print("QUERY_OURS_DONE");
