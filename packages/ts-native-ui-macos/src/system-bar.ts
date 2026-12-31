// The bar of the system painted as `<AppBar system>` says (`ts-native-ui-gpu/system-bar`). The window goes on being the one of the system: its
// bar lets the color of the window be seen, and what is written on it is for a dark or a light one. Only an app with that has this.
import { NSAppearance, NSAppearanceNameAqua, NSAppearanceNameDarkAqua, NSColor, NSView, NSWindowCloseButton } from "apple:AppKit";
import { NSOperationQueue } from "apple:Foundation";
import { barOfApp } from "@meedwire/ts-native-ui/app-bar";
import type { QuadWindow } from "@meedwire/ts-native-ui-gpu/quad-window";
import { watchSystemBar } from "@meedwire/ts-native-ui-gpu/system-bar";

// What the window was called before the app said it.
let nameOfApp: string | undefined = undefined;

export function startSystemBar(page: QuadWindow): void {
  // The page is being drawn: the window changes after it.
  watchSystemBar(page, ({ color, light, title }): void => NSOperationQueue.mainQueue.addOperationWithBlock((): void => {
    const holder = page.surface?.own.layer.delegate ?? null, window = holder === null ? null : NSView.cast(holder)?.window ?? null;
    if (window === null) return;
    nameOfApp ??= window.title;
    window.title = title ?? nameOfApp;
    const painted = color >= 0;
    // A bar of the app (`title-bar.ts`) keeps it so too.
    window.titlebarAppearsTransparent = painted || barOfApp().mounted > 0;
    window.backgroundColor = painted ? NSColor.colorWithSRGBRedGreenBlueAlpha((color >> 16) / 255, ((color >> 8) & 255) / 255, (color & 255) / 255, 1) : NSColor.windowBackgroundColor;
    // Not of the whole window: the components of the system in the page keep theirs.
    const strip = window.standardWindowButton(NSWindowCloseButton)?.superview ?? null;
    if (strip !== null) strip.appearance = painted ? NSAppearance.appearanceNamed(light ? NSAppearanceNameAqua : NSAppearanceNameDarkAqua) : null;
  }));
}
