// tsNativeAppRouter V1: fixture mínima de compilação para rotas estáticas e dinâmica.
import "native:string";
import {
  back,
  preload,
  push,
  replace,
  useParams,
  usePathname,
  useRouter,
} from "@meedwire/ts-native-ui";

type StaticRoute = {
  kind: "static";
  path: "/" | "/about";
  page: "home" | "about";
};

type DynamicRoute = {
  kind: "dynamic";
  path: "/users/[id]";
  page: "user";
};

type AppRoute = StaticRoute | DynamicRoute;

const homeRoute: StaticRoute = {
  kind: "static",
  path: "/",
  page: "home",
};

const aboutRoute: StaticRoute = {
  kind: "static",
  path: "/about",
  page: "about",
};

const userRoute: DynamicRoute = {
  kind: "dynamic",
  path: "/users/[id]",
  page: "user",
};

function isStaticRoute(route: AppRoute): route is StaticRoute {
  return route.kind === "static";
}

function isDynamicRoute(route: AppRoute): route is DynamicRoute {
  return route.kind === "dynamic";
}

const routes = [homeRoute, aboutRoute, userRoute] satisfies readonly AppRoute[];

let staticRouteCount = 0;
let dynamicRouteCount = 0;

for (const route of routes) {
  if (isStaticRoute(route)) {
    staticRouteCount += route.path.length;
  }

  if (isDynamicRoute(route)) {
    dynamicRouteCount += route.path.length;
  }
}

function resolveDynamicUser(pathname: string): string {
  return pathname.startsWith("/users/") ? pathname.slice("/users/".length) : "";
}

function exerciseRouterPublicSurface(): string {
  preload("/users/jane");
  push("/about");
  replace("/users/jane");
  const pathname = usePathname();
  const params = useParams();
  const id = params.id === undefined ? "none" : params.id;
  const router = useRouter();
  router.push("/users/mary");
  router.replace("/users/john");
  router.back();
  back();
  return `${pathname}:${id}:${params === params ? "params" : "no-params"}`;
}

const userPath = "/users/" + resolveDynamicUser("/users/jane");

const routeSummary = `s:${staticRouteCount}:d:${dynamicRouteCount}:${userPath}:${exerciseRouterPublicSurface()}`;
const _routeSummaryUsed = routeSummary;
