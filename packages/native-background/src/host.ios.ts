// iOS: the BGTaskScheduler. The system chooses the hour, by how the person uses the app, and never brings back an app that the person took out of the
// list of the open ones. Two requests go for the same moment: a refresh, short and more often, and a processing, longer, with the phone at rest.
import { BGAppRefreshTaskRequest, BGProcessingTaskRequest, BGTaskScheduler, type BGTask, type BGTaskRequest } from "apple:BackgroundTasks";
import { NSBundle, NSDate, NSNotificationCenter, NSOperationQueue } from "apple:Foundation";
import { UIApplication, UIApplicationDidEnterBackgroundNotification } from "apple:UIKit";
import { console } from "native:console";
import type { Engine } from "./engine.ts";
import { beginLater, runDue, settle, systemOf, TURN, type Phone } from "./host-phone.ts";
import { reachesOut } from "./online-posix.ts";
import type { System } from "./system.ts";
import { needTurns } from "./tick.ts";

export { leastInterval } from "./host-phone.ts";

const INET6 = 30;
const id = NSBundle.mainBundle.bundleIdentifier ?? "", REFRESH = id + ".refresh", PROCESSING = id + ".sync";

function submit(request: BGTaskRequest, at: number): void {
  request.earliestBeginDate = NSDate.dateWithTimeIntervalSince1970(at / 1000);
  // The simulator refuses all of them, and a phone the ones of an app that the person does not let work in the background.
  try { BGTaskScheduler.sharedScheduler.submitTaskRequest(request); } catch (error) {
    console.error("native-background: iOS did not take the request: " + (error instanceof Error ? error.message : ""));
  }
}
function ask(at: number | undefined): void {
  if (at === undefined) {
    for (const name of [REFRESH, PROCESSING]) BGTaskScheduler.sharedScheduler.cancelTaskRequestWithIdentifier(name);
    return;
  }
  const processing = BGProcessingTaskRequest.initWithIdentifier(PROCESSING);
  processing.requiresNetworkConnectivity = true;
  submit(BGAppRefreshTaskRequest.initWithIdentifier(REFRESH), at);
  submit(processing, at);
}
const phone: Phone = { ask, isOnline: (): boolean => reachesOut(INET6, true) };
export function openSystem(): System { return systemOf(phone); }

// The scene gives the program its turns, and the system may open the app without one.
let working = 0;
async function run(engine: Engine): Promise<void> {
  working++;
  needTurns("queue", TURN);
  await runDue(engine, phone);
  if (--working === 0) needTurns("queue", undefined);
}

export function begin(engine: Engine): void {
  beginLater(engine);
  // It is an error to register after the app is open, so this is while its modules run.
  for (const name of [REFRESH, PROCESSING]) {
    const known = BGTaskScheduler.sharedScheduler.registerForTaskWithIdentifierUsingQueueLaunchHandler(name, NSOperationQueue.mainQueue.underlyingQueue, (task: BGTask): void => {
      task.expirationHandler = (): void => { engine.stop(); };
      void run(engine).then((): void => { task.setTaskCompletedWithSuccess(true); });
    });
    if (!known) throw new Error("native-background: the Info.plist of the app does not have " + name + " in BGTaskSchedulerPermittedIdentifiers");
  }
  NSNotificationCenter.defaultCenter.addObserverForNameObjectQueueUsingBlock(UIApplicationDidEnterBackgroundNotification, null, null, (_note): void => {
    settle(phone);
    // What is running has some seconds more, as long as the system lets it.
    const application = UIApplication.sharedApplication;
    if (application === null) return;
    let held: number | undefined;
    const letGo = (): void => {
      if (held !== undefined) application.endBackgroundTask(held);
      held = undefined;
    };
    held = application.beginBackgroundTaskWithNameExpirationHandler("@meedwire/native-background", (): void => { engine.stop(); letGo(); });
    void run(engine).then(letGo);
  });
}
