import { whenExtended } from "native:link";
import { endService, enrollService, startService } from "./service-host.ts";
import type { Unavailable } from "./service-kind.ts";
import type { ServiceKind, ServiceNotification, ServiceRun } from "./service-run.ts";

export type { ServiceKind, ServiceNotification, ServiceRun } from "./service-run.ts";

/**
 * Work that goes on with the app closed for as long as its promise lasts. Every class of one says two things of itself:
 *
 *   static readonly kind = "connected-device";                             // what it is for: the system asks, and a phone checks it
 *   static readonly notification = { title: "Printer connected" };         // what Android shows while it runs
 *
 * One that fails runs again after 10 seconds. In macOS and Windows it has a process of its own, with no window, which starts with the login.
 */
export abstract class BackgroundService {
  abstract start(about: ServiceRun): Promise<void>;

  static enroll(name: string, made: ServiceClass<ServiceKind>): void {
    const { kind, notification } = made;
    enrollService(made, name, { kind, notification, open: (): ((about: ServiceRun) => Promise<void>) => (about: ServiceRun): Promise<void> => new made().start(about) });
  }
  static begin(made: object): void { startService(made); }
  static remove(made: object): void { endService(made); }
}

export interface ServiceClass<Kind extends ServiceKind> {
  new (): BackgroundService;
  readonly kind: Kind;
  readonly notification: ServiceNotification;
  enroll(name: string, made: ServiceClass<ServiceKind>): void;
  begin(made: object): void;
  remove(made: object): void;
}

type Reason<Kind extends ServiceKind> = { [One in Kind]: One extends keyof Unavailable ? Unavailable[One] : never }[Kind];
/** Nothing in a system that has the kind. In the others, a property that no class has, whose name is the reason: the compiler shows it. */
export type Here<Kind extends ServiceKind> = [Reason<Kind>] extends [never] ? unknown : { readonly [Why in Reason<Kind> & string]: never };

whenExtended(BackgroundService, {
  androidPermissions: ["android.permission.FOREGROUND_SERVICE", "android.permission.POST_NOTIFICATIONS"],
  androidServices: { "dev.nativets.extended.ServiceOfProgram": { "android:exported": "false" } },
});
// The type of each one in the manifest, the permission of the type, and one of those that Android wants beside it.
whenExtended(BackgroundService, { kind: "media-playback" }, {
  androidPermissions: ["android.permission.FOREGROUND_SERVICE_MEDIA_PLAYBACK"],
  androidServices: { "dev.nativets.extended.ServiceOfProgram": { "android:foregroundServiceType": "mediaPlayback" } },
  infoPlist: { UIBackgroundModes: ["audio"] },
});
whenExtended(BackgroundService, { kind: "microphone" }, {
  androidPermissions: ["android.permission.FOREGROUND_SERVICE_MICROPHONE", "android.permission.RECORD_AUDIO"],
  androidServices: { "dev.nativets.extended.ServiceOfProgram": { "android:foregroundServiceType": "microphone" } },
  infoPlist: { UIBackgroundModes: ["audio"] },
});
whenExtended(BackgroundService, { kind: "camera" }, {
  androidPermissions: ["android.permission.FOREGROUND_SERVICE_CAMERA", "android.permission.CAMERA"],
  androidServices: { "dev.nativets.extended.ServiceOfProgram": { "android:foregroundServiceType": "camera" } },
});
whenExtended(BackgroundService, { kind: "location" }, {
  androidPermissions: ["android.permission.FOREGROUND_SERVICE_LOCATION", "android.permission.ACCESS_COARSE_LOCATION"],
  androidServices: { "dev.nativets.extended.ServiceOfProgram": { "android:foregroundServiceType": "location" } },
  infoPlist: { UIBackgroundModes: ["location"] },
});
whenExtended(BackgroundService, { kind: "connected-device" }, {
  androidPermissions: ["android.permission.FOREGROUND_SERVICE_CONNECTED_DEVICE", "android.permission.CHANGE_NETWORK_STATE"],
  androidServices: { "dev.nativets.extended.ServiceOfProgram": { "android:foregroundServiceType": "connectedDevice" } },
  infoPlist: { UIBackgroundModes: ["bluetooth-central"] },
});
whenExtended(BackgroundService, { kind: "phone-call" }, {
  androidPermissions: ["android.permission.FOREGROUND_SERVICE_PHONE_CALL", "android.permission.MANAGE_OWN_CALLS"],
  androidServices: { "dev.nativets.extended.ServiceOfProgram": { "android:foregroundServiceType": "phoneCall" } },
});
whenExtended(BackgroundService, { kind: "data-sync" }, {
  androidPermissions: ["android.permission.FOREGROUND_SERVICE_DATA_SYNC"],
  androidServices: { "dev.nativets.extended.ServiceOfProgram": { "android:foregroundServiceType": "dataSync" } },
});
whenExtended(BackgroundService, { kind: "media-processing" }, {
  androidPermissions: ["android.permission.FOREGROUND_SERVICE_MEDIA_PROCESSING"],
  androidServices: { "dev.nativets.extended.ServiceOfProgram": { "android:foregroundServiceType": "mediaProcessing" } },
});
whenExtended(BackgroundService, { kind: "health" }, {
  androidPermissions: ["android.permission.FOREGROUND_SERVICE_HEALTH", "android.permission.HIGH_SAMPLING_RATE_SENSORS"],
  androidServices: { "dev.nativets.extended.ServiceOfProgram": { "android:foregroundServiceType": "health" } },
});
whenExtended(BackgroundService, { kind: "remote-messaging" }, {
  androidPermissions: ["android.permission.FOREGROUND_SERVICE_REMOTE_MESSAGING"],
  androidServices: { "dev.nativets.extended.ServiceOfProgram": { "android:foregroundServiceType": "remoteMessaging" } },
});
