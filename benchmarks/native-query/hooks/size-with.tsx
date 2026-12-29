// What `useQuery` and `useMutation` add to a page that has hooks already: this one against size-without.tsx.
import { console } from "native:console";
import { QueryClient, QueryClientProvider, useMutation, useQuery } from "@tanstack/react-query";
import { parse } from "@meedwire/ts-native-ui-css";
import { ScenePage } from "@meedwire/ts-native-ui-test/scene-api";

const client = new QueryClient();
function Name() {
  const { data } = useQuery({ queryKey: ["name"], queryFn: async () => "ada", initialData: "ada", staleTime: Infinity }), { isPending } = useMutation({ mutationFn: async () => {} });
  return <p>{isPending ? "" : data}</p>;
}
const page = new ScenePage(<QueryClientProvider client={client}><Name /></QueryClientProvider>, parse(""), 400, 400, 1, {});
console.log(page.lines().map((line) => line.text).join());
