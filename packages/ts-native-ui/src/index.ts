// The public face of ts-native-ui: signals (signals.ts), what JSX makes (nodes.ts, jsx.ts), events (events.ts), addresses
// (router.ts), what the platform gives native modules (native-host.ts), the errors nothing caught (errors.ts), more windows (windows.ts), how long the page is busy (work.ts) and if the app is in view (visibility.ts). The end of each list is only for the engine.
export { inlineStyleCss } from "./inline-style.ts";
export type { InlineStyle } from "./inline-style.ts";
export type {
  UIAnimationEvent, UIAnimationEventHandler, UICheckedEvent, UICheckedEventHandler, UICheckedTarget, UIEventHandler, UIFieldEvent, UIFieldEventHandler, UIFieldTarget, UIImageEvent, UIImageEventHandler, UICloseEvent, UICloseHandler, UIToggleEvent, UIToggleHandler,
  UILayoutEvent, UILayoutEventHandler, UIPointerEvent, UIPointerInputEvent, UIPointerInputHandler, UIScrollEvent, UIScrollEventHandler, UITransitionEvent, UITransitionEventHandler,
} from "./events.ts";
export { computed, effect, getContentRevision, reactive, runReactiveTransaction, signal } from "./signals.ts";
export type { ReactiveScalar, Signal } from "./signals.ts";
export {
  hasChangedWatchers, markContentChanged, newOwnerScope, onChangedWatchers, ownsSomething, releaseOwnerScope, runOwned, takeChangedWatchers, tellWatcher, unwatchSignals, watchSignals,
} from "./signals.ts";
export { newCell, readCell, writeCell } from "./signals.ts";
export type { ComponentState, OwnedRun, OwnerScope, SignalCell, ValueCell } from "./signals.ts";
export { isElement, isFragment, isSignal } from "./nodes.ts";
export type { UIChildren } from "./jsx-types.ts";
export type { NativeMount, UIComponent, UIElement, UIFragment, UINode, UIProps, UITextValue } from "./nodes.ts";
export {
  NODE_ELEMENT, NODE_LIST, attributeOn, attributeText, checkedHandler, controlKind, fieldEvent, fieldHandler, isComponentNode, isListContent, nodeFromSignal, runComponent,
  oneNode, sameComponent, sameProps, svgNodeOf, svgText, textOf, valueNow,
} from "./nodes.ts";
export type { UIComponentNode, UIListContent, UIPropChildren, UISvgNode } from "./nodes.ts";
export { Fragment, jsx, jsxComponent, jsxs } from "./jsx.ts";
export {
  Link, Slot, Stack, back, canGoBack, dismissAll, dismissTo, getRouterState, isInternalHref, openPath, preload, push, replace, resolveLinkPathname, router, useLocalSearchParams, useParams,
  usePathname, useRouter, useSegments,
} from "./router.ts";
export type { AppRoutes, Href, LinkHref } from "./app-routes.ts";
export type { CardsOf, DrawerScreenOptions, HeaderButtonProps, LinkProps, Pathname, Route, RouteLine, Router, RouterParams, RouterState, SlotProps, StackProps, StackAnimation, StackProtectedProps, StackScreenOptions, StackScreenProps, TabIconProps, TabsScreenOptions, UseRouterState } from "./router.ts";
export { __ntui_set_root_redirect, registerNavigationCallback, cardsIn, mainRoute, registerRouteHost, screenAt, setRouteParam } from "./router.ts";
export { Tabs } from "./tabs.ts";
export { Drawer, closeDrawer, openDrawer, toggleDrawer } from "./drawer.ts";
export type { DrawerProps, DrawerScreenProps } from "./drawer.ts";
export type { TabsProps, TabsScreenProps } from "./tabs.ts";
export type { Panes } from "./route-panes.ts";
export { AppBar, WindowControls } from "./app-bar.ts";
export type { AppBarProps, SystemAppBarProps, WindowControlsProps } from "./app-bar.ts";
export { openWindow } from "./windows.ts";
export type { AppWindow, WindowOptions } from "./windows.ts";
export { getNativeEnv, getNativeHost, onNativeReady } from "./native-host.ts";
export type { NativeEnv, NativeHost } from "./native-host.ts";
export { __ntui_set_native_env, __ntui_set_native_host } from "./native-host.ts";
export { focusOn } from "./focus.ts";
export { takeFocusWanted } from "./focus.ts";
export { scrollTo } from "./scroll.ts";
export type { UIScrollTarget, UIScrollWish } from "./scroll.ts";
export { takeScrollWishes } from "./scroll.ts";
export { onKey } from "./keys.ts";
export type { UIKeyListener, UIKeyPress } from "./keys.ts";
export { isKeyHeard, tellKey } from "./keys.ts";
export { onError } from "./errors.ts";
export type { UIErrorListener, UIErrorPlace } from "./errors.ts";
export { tellError } from "./errors.ts";
export { onStall, takeWork, workSoFar } from "./work.ts";
export type { UIWork } from "./work.ts";
export { workEnds, workStarts } from "./work.ts";
export { isAppVisible } from "./visibility.ts";
export { __ntui_set_visible } from "./visibility.ts";
