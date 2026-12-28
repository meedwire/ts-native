// iOS: the window of the Files app, over the one of the app. It gives a copy of each file, in a folder that is only of this app.
import { setTimeout } from "native:timers";
import { UIAdaptivePresentationControllerDelegate, UIApplication, UIDocumentPickerDelegate, UIDocumentPickerViewController, UIWindowScene, type UIViewController } from "apple:UIKit";
import { UTType } from "apple:UniformTypeIdentifiers";
import { FilePickerError, type ChosenFile, type Filter } from "./pick.ts";
import { fileAt } from "./file-url.ts";

function typesOf(filter: Filter): UTType[] {
  const asked = filter.images ? [UTType.typeWithIdentifier("public.image")] : filter.extensions?.map((extension) => UTType.typeWithFilenameExtension(extension)) ?? [];
  const types = asked.filter((type) => type !== null);
  // One without a type would not be shown: then all are, and the name decides.
  return types.length > 0 && types.length === asked.length ? types : [UTType.typeWithIdentifier("public.item")].filter((type) => type !== null);
}
/** What is in front in the window of the app. */
function front(): UIViewController | null {
  for (const one of UIApplication.sharedApplication?.connectedScenes?.allObjects ?? []) {
    let shown = UIWindowScene.cast(one)?.windows[0]?.rootViewController ?? null;
    while (shown !== null && shown.presentedViewController !== null) shown = shown.presentedViewController;
    if (shown !== null) return shown;
  }
  return null;
}
export async function openPicker(filter: Filter, many: boolean): Promise<ChosenFile[] | null> {
  const over = front();
  if (over === null) throw new FilePickerError("unavailable");
  const picker = UIDocumentPickerViewController.initForOpeningContentTypesAsCopy(typesOf(filter), true);
  picker.allowsMultipleSelection = many;
  return new Promise((resolve) => {
    // The answer goes through a timer, which wakes the page: a call of the system by itself does not.
    const answered = (files: ChosenFile[] | null): void => { setTimeout(() => { resolve(files); }, 0); };
    picker.delegate = UIDocumentPickerDelegate.implement({
      documentPickerDidPickDocumentsAtURLs: (_picker, urls): void => { answered(urls.map(fileAt)); },
      documentPickerWasCancelled: (_picker): void => { answered(null); },
    });
    over.presentViewControllerAnimatedCompletion(picker, true, null);
    // Pulling the window down is giving up too.
    const pulled = picker.presentationController;
    if (pulled !== null) pulled.delegate = UIAdaptivePresentationControllerDelegate.implement({ presentationControllerDidDismiss: (_controller): void => { answered(null); } });
  });
}
