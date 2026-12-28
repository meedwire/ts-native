// The public face of ts-native-ui: signals (signals.ts), what JSX makes (nodes.ts, jsx.ts), events (events.ts), addresses
// (router.ts), what the platform gives native modules (native-host.ts) and if the app is in view (visibility.ts). The end of each list is only for the engine.
export { inlineStyleCss } from "./inline-style.ts";
export type { InlineStyle } from "./inline-style.ts";
export type {
  UIAnimationEvent, UIAnimationEventHandler, UICheckedEvent, UICheckedEventHandler, UICheckedTarget, UIEventHandler, UIImageEvent, UIImageEventHandler, UIToggleEvent, UIToggleHandler,
  UILayoutEvent, UILayoutEventHandler, UIPointerEvent, UIPointerInputEvent, UIPointerInputHandler, UIScrollEvent, UIScrollEventHandler, UITransitionEvent, UITransitionEventHandler,
} from "./events.ts";
export { computed, effect, getContentRevision, reactive, runReactiveTransaction, signal } from "./signals.ts";
export type { ReactiveScalar, Signal } from "./signals.ts";
export {
  hasChangedWatchers, markContentChanged, newOwnerScope, onChangedWatchers, ownsSomething, releaseOwnerScope, runOwned, takeChangedWatchers, unwatchSignals, watchSignals,
} from "./signals.ts";
export type { OwnedRun, OwnerScope, SignalCell } from "./signals.ts";
export { isElement, isFragment, isSignal } from "./nodes.ts";
export type { UIChildren } from "./jsx-types.ts";
export type { NativeMount, UIComponent, UIElement, UIFragment, UINode, UIProps, UITextValue } from "./nodes.ts";
export {
  NODE_ELEMENT, NODE_LIST, attributeOn, attributeText, checkedHandler, controlKind, fieldHandler, isComponentNode, isListContent, nodeFromSignal, runComponent,
  sameComponent, sameProps, svgNodeOf, svgText, textOf, valueNow,
} from "./nodes.ts";
export type { UIComponentNode, UIListContent, UISvgNode } from "./nodes.ts";
export { Fragment, jsx, jsxComponent, jsxs } from "./jsx.ts";
export {
  Link, Slot, Stack, back, canGoBack, getRouterState, isInternalHref, preload, push, replace, resolveLinkPathname, router, useLocalSearchParams, useParams,
  usePathname, useRouter, useSegments,
} from "./router.ts";
export type { Href, LinkProps, Pathname, Router, RouterParams, RouterState, SlotProps, StackProps, UseRouterState } from "./router.ts";
export { __ntui_set_root_redirect, registerNavigationCallback, setRouteParam } from "./router.ts";
export { getNativeEnv, getNativeHost, onNativeReady } from "./native-host.ts";
export type { NativeEnv, NativeHost } from "./native-host.ts";
export { __ntui_set_native_env, __ntui_set_native_host } from "./native-host.ts";
export { isAppVisible } from "./visibility.ts";
export { __ntui_set_visible } from "./visibility.ts";
