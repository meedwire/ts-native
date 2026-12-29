import { expect, test } from "bun:test";
import { rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { compileToAssembly } from "@meedwire/ts-native-compiler";

/** What is inferred, what a `status` narrows, and what is refused: each line that ends in `// bad` is one, and no other line is. */
const PROGRAM = `import {
  keepPreviousData, QueryClient, queryOptions, skipToken, useInfiniteQuery, useIsFetching, useIsMutating, useMutation, useQueries, useQuery, useQueryClient, type UseQueryResult,
} from "@meedwire/ts-native-ui-query";
interface User { readonly id: number; readonly name: string }
const client = new QueryClient();
const user = (id: number) => queryOptions({ queryKey: ["user", id], queryFn: async (): Promise<User> => ({ id, name: "a" }) });
export function Reads(props: { id: number | undefined }) {
  const id = props.id, near: QueryClient = useQueryClient();
  const one = useQuery(user(1));
  const r1: string = one.data.name; // bad
  if (one.isSuccess) { const r2: string = one.data.name; const r3: null = one.error; }
  if (one.status === "error") { const r4: string = one.error.message; }
  if (one.isPending) return undefined;
  const r5: string | undefined = one.data?.name;
  const { data: name = "none" } = useQuery({ queryKey: ["a", 1], queryFn: async () => 1, select: (value) => value.toFixed(1), staleTime: 1000, placeholderData: keepPreviousData });
  const r6: string = name;
  const r7: number = name; // bad
  useQuery({ queryKey: ["a"], queryFn: () => 1, select: (value: string) => value }); // bad
  const given = useQuery<User, Error, string>({ queryKey: ["g"], queryFn: async () => ({ id: 1, name: "a" }), select: (value) => value.name });
  const r8: string | undefined = given.data;
  const off = useQuery({ queryKey: ["user", id], queryFn: id === undefined ? skipToken : (): number => id, enabled: id !== undefined, subscribed: true });
  const r9: number | undefined = off.data;
  const shown: UseQueryResult<User> = useQuery(user(2), client);
  const pages = useInfiniteQuery({ queryKey: ["p"], initialPageParam: 1, queryFn: async ({ pageParam }) => pageParam + 1, getNextPageParam: (last) => last });
  const r10: number | undefined = pages.data?.pages[0];
  const many = useQueries({ queries: [user(1), { queryKey: ["n"], queryFn: () => 7 }] });
  const r11: number | undefined = many[1].data, r12: string | undefined = many[0].data?.name;
  const r13: string | undefined = many[1].data; // bad
  const count: number = useQueries({ queries: [user(1), user(2)], combine: (all) => all.filter((result) => result.isSuccess).length });
  const busy: number = useIsFetching({ queryKey: ["user"] }) + useIsMutating();
  return undefined;
}
export function Writes() {
  const near = useQueryClient();
  const saving = useMutation({ mutationFn: async (name: string) => name.length, onMutate: () => ({ before: 1 }), onError: (_error, _name, undo) => { const u: number | undefined = undo?.before; }, onSuccess: () => near.invalidateQueries({ queryKey: ["user"] }) });
  saving.mutate("a", { onSuccess: (size) => { const s: number = size; } });
  saving.mutate(1); // bad
  const later: Promise<number> = saving.mutateAsync("a");
  if (saving.isSuccess) { const d1: number = saving.data; const d2: string = saving.variables; }
  const d3: number = saving.data; // bad
  if (saving.isError) { const d4: string = saving.error.message; }
  const plain = useMutation({ mutationFn: async () => {} });
  plain.mutate();
  const typed = useMutation<void, Error, { readonly line: string }>({ mutationFn: async (value) => { value.line.trim(); } });
  typed.mutate({ line: "a" });
  typed.mutate({ lines: "a" }); // bad
  return undefined;
}
`;
test("what a component gets has the types of the original, without casts", () => {
  const entry = join(import.meta.dir, "../types-program.ts");
  writeFileSync(entry, PROGRAM);
  try {
    const { diagnostics } = compileToAssembly({ entry, diagnosticsOnly: true }), found: number[] = [];
    for (const { severity, formatted, message } of diagnostics) if (severity === "error") found.push(Number(/:(\d+):\d+/.exec(formatted ?? message)?.[1] ?? 0));
    const expected = PROGRAM.split("\n").flatMap((line, index) => (line.endsWith("// bad") ? [index + 1] : []));
    expect([...new Set(found)].sort((a, b) => a - b)).toEqual(expected);
  } finally {
    rmSync(entry, { force: true });
  }
}, 120000);
