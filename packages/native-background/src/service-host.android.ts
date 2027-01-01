// Android: one foreground service for all of the ones of the app, with the kinds of the ones that run and one notification, the one of the last.
//
// The class of the service is written by the compiler (`android:extends`), and the manifest has it with the needs in `service.ts`.
import { context } from "android:context";
import { Notification_Builder, NotificationChannel, NotificationManager, PendingIntent, Service, type Notification } from "android:android.app";
import { Intent } from "android:android.content";
import { ServiceInfo } from "android:android.content.pm";
import { Build_VERSION } from "android:android.os";
import { ServiceCalls, ServiceOfProgram } from "android:extends/android.app.Service+onStartCommand+onTimeout/2+onDestroy";
import { console } from "native:console";
import { present } from "./present.ts";
import { enrollService as enroll, leaveServices, resumeServices, showServices } from "./service-phone.ts";
import type { ServiceEntry, ServiceKind } from "./service-run.ts";

export { endService, startService } from "./service-phone.ts";

const SERVICE = "dev.nativets.extended.ServiceOfProgram", CHANNEL = "@meedwire/native-background", NOTIFICATION = 0x6e62_0010;
/** Android 8 has channels, and 10 has kinds. */
const CHANNELS = 26, KINDS = 29;

function typeOf(kind: ServiceKind): number {
  switch (kind) {
    case "media-playback": return ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK;
    case "microphone": return ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE;
    case "camera": return ServiceInfo.FOREGROUND_SERVICE_TYPE_CAMERA;
    case "location": return ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION;
    case "connected-device": return ServiceInfo.FOREGROUND_SERVICE_TYPE_CONNECTED_DEVICE;
    case "phone-call": return ServiceInfo.FOREGROUND_SERVICE_TYPE_PHONE_CALL;
    case "data-sync": return ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC;
    case "media-processing": return ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PROCESSING;
    case "health": return ServiceInfo.FOREGROUND_SERVICE_TYPE_HEALTH;
    case "remote-messaging": return ServiceInfo.FOREGROUND_SERVICE_TYPE_REMOTE_MESSAGING;
  }
}

function notificationOf({ notification: { title, text } }: ServiceEntry): Notification {
  const { SDK_INT } = Build_VERSION;
  let made: Notification_Builder;
  if (SDK_INT >= CHANNELS) {
    // Asking for the same channel again changes nothing, and Android shows its name in the settings of the app.
    present(context.getSystemService(NotificationManager), "NotificationManager").createNotificationChannel(new NotificationChannel(CHANNEL, title, NotificationManager.IMPORTANCE_LOW));
    made = new Notification_Builder(context, CHANNEL);
  } else made = new Notification_Builder(context);
  made.setContentTitle(title);
  if (text !== undefined) made.setContentText(text);
  made.setSmallIcon(present(context.getApplicationInfo(), "ApplicationInfo").icon);
  made.setOngoing(true);
  const opens = context.getPackageManager()?.getLaunchIntentForPackage(present(context.getPackageName(), "name for the app")) ?? null;
  if (opens !== null) made.setContentIntent(PendingIntent.getActivity(context, 0, opens, PendingIntent.FLAG_IMMUTABLE));
  return present(made.build(), "Notification");
}

let held: Service | undefined, asked = false, ours = false, shown: readonly ServiceEntry[] = [];

function say(error: unknown): void { console.error("native-background: Android did not take the service: " + (error instanceof Error ? error.message : "")); }

/** Android may still say no here: to a kind whose permission the person did not give, or whose hours of the day are over. */
function showOn(service: Service, entries: readonly ServiceEntry[]): void {
  const last = entries.at(-1);
  if (last === undefined) { letGo(service); return; }
  try {
    if (Build_VERSION.SDK_INT >= KINDS) service.startForeground(NOTIFICATION, notificationOf(last), entries.reduce((all, one) => all | typeOf(one.kind), 0));
    else service.startForeground(NOTIFICATION, notificationOf(last));
  } catch (error) {
    say(error);
    leaveServices();
  }
}
/** One that is asked for from here on is another service, which Android makes after the end of this one. */
function letGo(service: Service): void {
  held = undefined;
  asked = false;
  ours = true;
  service.stopSelf();
}
function tell(running: readonly ServiceEntry[]): void {
  shown = running;
  if (held !== undefined) showOn(held, running);
  else if (!asked && running.length > 0) {
    const intent = new Intent();
    intent.setClassName(context, SERVICE);
    // `startForegroundService` ends the app when the notification does not come, and lets nothing start that this does not.
    context.startService(intent);
    asked = true;
  }
}

let answers = false;
export function enrollService(made: object, name: string, entry: ServiceEntry): void {
  enroll(made, name, entry);
  if (answers) return;
  answers = true;
  showServices(tell);
  ServiceOfProgram.answer(ServiceCalls.implement({
    onBind: () => null,
    onStartCommand: (service): number => {
      held = service;
      // Android started it again by itself, in a new process.
      if (!asked) resumeServices();
      asked = true;
      showOn(service, shown);
      return Service.START_STICKY;
    },
    // Android 15 gives six hours a day to some of the kinds, and then some seconds to end.
    onTimeout: (): void => { leaveServices(); },
    onDestroy: (): void => {
      if (ours) { ours = false; return; }
      held = undefined;
      asked = false;
      leaveServices();
    },
  }));
}
