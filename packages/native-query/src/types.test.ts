import { expect, test } from "bun:test";
import { rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { compileToAssembly } from "@meedwire/ts-native-compiler";

/** What is inferred, what a `status` narrows, and what is refused: each line that ends in `// bad` is one, and no other line is. */
const PROGRAM = `import { console } from "native:console";
import { InfiniteQueryObserver, MutationObserver, QueriesObserver, QueryClient, QueryObserver, queryOptions, skipToken } from "@meedwire/native-query";
interface User { readonly id: number; readonly name: string }
const client = new QueryClient();
const readUser = async (): Promise<User> => ({ id: 1, name: "a" });
const user = (id: number) => queryOptions({ queryKey: ["user", id], queryFn: async (): Promise<User> => ({ id, name: "a" }) });
const n1: string | undefined = client.getQueryData(user(1).queryKey)?.name;
const n2: number = client.getQueryData(user(1).queryKey)?.name; // bad
const n3: unknown = client.getQueryData(["user", 1]);
const n4: User | undefined = client.getQueryData(["user", 1]); // bad
const n5 = client.getQueryData<User>(["user", 1]); // bad
client.setQueryData(user(1).queryKey, { id: 1, name: "b" });
client.setQueryData(user(1).queryKey, { id: 1 }); // bad
client.setQueryData(user(1).queryKey, (old) => old && { ...old, name: "c" });
client.setQueryData(["user", 1], { id: 1, name: "b" }); // bad
const result = new QueryObserver(client, user(1)).getCurrentResult();
const r1: string = result.data.name; // bad
if (result.isSuccess) { const r2: string = result.data.name; const r3: null = result.error; }
if (result.status === "error") { const r4: string = result.error.message; }
if (result.isPending) { const r5: undefined = result.data; }
const picked = new QueryObserver(client, { ...user(1), select: (value: User) => value.id }).getCurrentResult();
const r6: number | undefined = picked.data;
const r7: string | undefined = picked.data; // bad
const inferred = new QueryObserver(client, { queryKey: ["a"], queryFn: () => 1, select: (value) => value.toFixed(1) }).getCurrentResult();
const r8: string | undefined = inferred.data;
new QueryObserver(client, { queryKey: ["a"], queryFn: () => 1, select: (value: string) => value }); // bad
new QueryObserver(client, { queryKey: ["a", 1] as const, queryFn: ({ queryKey }) => queryKey[1].toFixed(1) });
const skipped = new QueryObserver(client, { queryKey: ["a"], queryFn: n1 === "x" ? (): number => 1 : skipToken }).getCurrentResult();
const r9: number | undefined = skipped.data;
const many = new QueriesObserver(client, [user(1), { queryKey: ["n"], queryFn: () => 7 }]).getCurrentResult();
const r10: number | undefined = many[1].data, r11: string | undefined = many[0].data?.name;
const r12: string | undefined = many[1].data; // bad
const saving = new MutationObserver(client, { mutationFn: async (name: string) => name.length, onMutate: () => ({ before: 1 }), onError: (_error, _name, undo) => { const u: number | undefined = undo?.before; } });
saving.mutate("a").then((value) => value.toFixed(1));
saving.mutate(1); // bad
const done = saving.getCurrentResult();
if (done.isSuccess) { const d1: number = done.data; const d2: string = done.variables; }
const d3: number = done.data; // bad
new MutationObserver<void, Error, { readonly line: string }>(client, { mutationFn: async (value) => { console.log(value.line); } }).mutate({ line: "a" });
new MutationObserver<string | void, Error>(client, { mutationFn: async () => {} }).mutate();
new MutationObserver<number, TypeError, string>(client, { mutationFn: (value) => value.length, onError: (error) => { const own: TypeError = error; } });
new MutationObserver<number, unknown, string>(client, { mutationFn: (value) => value.length }).mutate(1); // bad
const typed = new QueryObserver<User, Error, string>(client, { queryKey: ["user", 1], queryFn: () => readUser(), select: (value) => value.name }).getCurrentResult();
const t1: string | undefined = typed.data;
const pages = new InfiniteQueryObserver<User[], Error, number, readonly string[], number>(client, {
  queryKey: ["p"], initialPageParam: 1, queryFn: async ({ pageParam }) => [{ id: pageParam.valueOf(), name: "a" }], getNextPageParam: (last, all) => last.length + all.length, select: (value) => value.pageParams[0] ?? 0,
}).getCurrentResult();
const p1: number | undefined = pages.data;
const plain = new InfiniteQueryObserver(client, { queryKey: ["p"], initialPageParam: 1, queryFn: async ({ pageParam }) => pageParam + 1, getNextPageParam: (last) => last }).getCurrentResult();
const p2: number | undefined = plain.data?.pages[0];
const { data, isSuccess } = result;
if (isSuccess) console.log(data.name);
const copy = { ...result }; console.log(copy.status); // bad
`;

test("the types: inferred from the options, narrowed by the status, and no word taken for the type of a key", () => {
  // Beside the package, so that it is found by its name.
  const entry = join(import.meta.dir, `.types-${process.pid}.ts`);
  writeFileSync(entry, PROGRAM);
  try {
    const { diagnostics } = compileToAssembly({ entry, diagnosticsOnly: true });
    const refused = diagnostics.filter((one) => one.severity === "error").map((one) => Number(/:(\d+):\d+/.exec(one.formatted ?? one.message)?.[1]));
    const wanted = PROGRAM.split("\n").flatMap((line, at) => (line.endsWith("// bad") ? [at + 1] : []));
    expect([...new Set(refused)].sort((a, b) => a - b)).toEqual(wanted);
  } finally {
    rmSync(entry);
  }
}, 60000);
