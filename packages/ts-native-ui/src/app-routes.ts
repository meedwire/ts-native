// The addresses of the app, for its types only. `ts-native types` writes them in `routes.d.ts` at the root of the app:
//   declare module "@meedwire/ts-native-ui/app-routes" { interface AppRoutes { path: "/" | `/orders/${string}` } }
// Without that file every address is a string.
export interface AppRoutes {}

type Paths = AppRoutes extends { path: infer P extends string } ? P : string;
/** An address of the app, alone or with a query, or one that starts from the page that shows. */
export type Href = string extends Paths ? string : Paths | `${Paths}?${string}` | `${Paths}#${string}` | `?${string}` | `#${string}` | `./${string}` | `../${string}`;
/** The same, or one of outside. */
export type LinkHref = string extends Paths ? string : Href | `${"http" | "https" | "mailto" | "tel" | "sms"}:${string}`;
