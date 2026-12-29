// The same as `size-fetch-without.ts`, through the package. It is only compiled.
import { console } from "native:console";
import { QueryClient, QueryObserver } from "@meedwire/native-query";

const read = async (signal: AbortSignal): Promise<string> => (await fetch("http://localhost/", { signal })).text();
new QueryObserver(new QueryClient(), { queryKey: ["one"], queryFn: ({ signal }) => read(signal) }).subscribe((result) => { if (result.isSuccess) console.log(result.data); });
