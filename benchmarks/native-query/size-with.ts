// A program that shows one query. Its size less the one of `size-without.ts` is what the package adds.
import { console } from "native:console";
import { QueryClient, QueryObserver } from "@meedwire/native-query";

const observer = new QueryObserver(new QueryClient(), { queryKey: ["one"], queryFn: async () => 1 });
const stop = observer.subscribe((result) => {
  if (result.isSuccess) { console.log(result.data); stop(); }
});
