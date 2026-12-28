// iOS: the address comes to the scene. The one that opened the app comes before its window, to the delegate of the application, and the others to
// the delegate of the scene: the host of the window hears both by notifications, and leaves the two places free.
import { setTimeout } from "native:timers";
import { NSNotificationCenter, NSSet } from "apple:Foundation";
import {
  UIApplication, UIApplicationDelegate, UIApplicationDidFinishLaunchingNotification, UIOpenURLContext, UISceneDelegate, UISceneWillConnectNotification, UIWindowScene,
} from "apple:UIKit";
import { linkQueue } from "./link-queue.ts";

const links = linkQueue();

function take(contexts: NSSet): void {
  for (const one of contexts.allObjects) links.take(UIOpenURLContext.cast(one)?.URL.absoluteString ?? "");
  // A call of the system by itself does not wake the page; a timer does.
  setTimeout((): void => {}, 0);
}

const whole = UIApplicationDelegate.implement({
  applicationConfigurationForConnectingSceneSessionOptions: (_application, session, options) => {
    // The header says that there is always a set, and there is none when no address opened the app.
    const contexts = options.valueForKey("URLContexts"), all = contexts === null ? null : NSSet.cast(contexts);
    if (all !== null) take(all);
    return session.configuration;
  },
});
const window = UISceneDelegate.implement({ sceneOpenURLContexts: (_scene, contexts): void => { take(contexts); } });

// As the program starts: the notifications come once, before any page is there.
NSNotificationCenter.defaultCenter.addObserverForNameObjectQueueUsingBlock(UIApplicationDidFinishLaunchingNotification, null, null, (_note): void => {
  const application = UIApplication.sharedApplication;
  if (application !== null) application.delegate = whole;
});
NSNotificationCenter.defaultCenter.addObserverForNameObjectQueueUsingBlock(UISceneWillConnectNotification, null, null, (note): void => {
  const scene = note.object === null ? null : UIWindowScene.cast(note.object);
  if (scene !== null) scene.delegate = window;
});

export function onLink(listener: (address: string) => void): () => void { return links.on(listener); }
