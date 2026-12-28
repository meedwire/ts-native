// Android: the Intent of the Activity, read when it is first asked and each time the app comes to the front. An app that is already open gets
// a new one only if its host keeps it (`setIntent` in `onNewIntent`): see KNOWN_ISSUES.
import { activity } from "android:app";
import { Intent } from "android:android.content";
import { onActiveChange } from "./activity.ts";
import { linkQueue, type LinkQueue } from "./link-queue.ts";

let links: LinkQueue | undefined, last: Intent | null = null;

function read(queue: LinkQueue): void {
  const intent = activity.getIntent();
  if (intent === null || (last !== null && intent.equals(last))) return;
  last = intent;
  // One opened again from the list of recent apps brings the address that was already taken.
  if (intent.getAction() !== Intent.ACTION_VIEW || (intent.getFlags() & Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) !== 0) return;
  queue.take(intent.getDataString() ?? "");
}
function watched(): LinkQueue {
  if (links !== undefined) return links;
  const made = linkQueue();
  links = made;
  read(made);
  onActiveChange((active: boolean): void => { if (active) read(made); });
  return made;
}

export function onLink(listener: (address: string) => void): () => void { return watched().on(listener); }
