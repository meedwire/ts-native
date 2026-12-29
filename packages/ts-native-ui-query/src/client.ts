// The client that the components inside of a provider use, and who tells it that the app came back to the front.
import { effect, isAppVisible } from "@meedwire/ts-native-ui";
import { createContext, createElement, useContext, useEffect, type Context, type ReactElement, type ReactNode } from "react";
import { focusManager, type QueryClient } from "@meedwire/native-query";

// To be told only of what changes: who starts to listen is not coming back.
focusManager.setEventListener((setFocused) => effect(() => {
  const visible = isAppVisible();
  if (visible !== focusManager.isFocused()) setFocused(visible);
}));

export const QueryClientContext: Context<QueryClient | undefined> = createContext<QueryClient | undefined>(undefined);
/** The client given here or, without one, that of the nearest `QueryClientProvider`. */
export function useQueryClient(client?: QueryClient): QueryClient {
  const near = useContext(QueryClientContext), used = client ?? near;
  if (used === undefined) throw new Error("No QueryClient set, use QueryClientProvider to set one");
  return used;
}
export interface QueryClientProviderProps { client: QueryClient; children?: ReactNode }
export function QueryClientProvider({ client, children }: QueryClientProviderProps): ReactElement {
  useEffect(() => {
    client.mount();
    return () => client.unmount();
  }, [client]);
  return createElement(QueryClientContext.Provider, { value: client, children });
}
