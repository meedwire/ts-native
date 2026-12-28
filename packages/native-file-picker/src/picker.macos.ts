// macOS: the open panel of AppKit, over the window of the app.
import { setTimeout } from "native:timers";
import { NSApplication, NSModalResponseOK, NSOpenPanel } from "apple:AppKit";
import { UTType } from "apple:UniformTypeIdentifiers";
import type { ChosenFile, Filter } from "./pick.ts";
import { fileAt } from "./file-url.ts";

export function panelOf(filter: Filter, many: boolean): NSOpenPanel {
  const panel = NSOpenPanel.openPanel();
  panel.canChooseFiles = true;
  panel.canChooseDirectories = false;
  panel.allowsMultipleSelection = many;
  const asked = filter.images ? [UTType.typeWithIdentifier("public.image")] : filter.extensions?.map((extension) => UTType.typeWithFilenameExtension(extension)) ?? [];
  const types = asked.filter((type) => type !== null);
  // One without a type would not be shown: then all are, and the name decides.
  if (types.length > 0 && types.length === asked.length) panel.allowedContentTypes = types;
  return panel;
}
/** What the person picked in `panel`, or null. The answer goes through a timer, which wakes the page: a call of the system by itself does not. */
export function askPanel(panel: NSOpenPanel): Promise<ChosenFile[] | null> {
  return new Promise((resolve) => {
    const answered = (response: number): void => {
      const files = response === NSModalResponseOK ? panel.URLs.map(fileAt) : null;
      setTimeout(() => { resolve(files); }, 0);
    };
    const window = NSApplication.sharedApplication.keyWindow;
    if (window === null) panel.beginWithCompletionHandler(answered);
    else panel.beginSheetModalForWindowCompletionHandler(window, answered);
  });
}
export function openPicker(filter: Filter, many: boolean): Promise<ChosenFile[] | null> { return askPanel(panelOf(filter, many)); }
