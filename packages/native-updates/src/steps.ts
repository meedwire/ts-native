// What a device tells about an update. Only what is listed here travels: no free text, so nothing of the person's can go along.

/**
 * What a later version of this library may need to say. The typed reader refuses a field it does not know, and these texts are read by who is older:
 * the launcher, which no update replaces, and the version a device goes back to. So a new field goes here, never beside the others, and a new step does not exist.
 */
export type Extra = Readonly<Record<string, string>>;

/** Where a device is with a release. `offered` is written by the server, all the others by the device. */
export type Step = "offered" | "downloading" | "ready" | "opening" | "confirmed" | "failed" | "undone" | "canceled";

/** What stopped an update before it opened. */
export type FailedAt = "network" | "disk" | "patch" | "checksum" | "signature" | "install";

/** Why the launcher went back to the version before. */
export type UndoneBy = "crashed-opening" | "missing" | "never-drew" | "crashed-after" | "canceled" | "asked";

export interface StepEvent {
  readonly kind: "step";
  /** Grows by one in each device, and never goes back: it is what tells a repeated event from a new one. */
  readonly order: number;
  readonly release: string;
  readonly step: Step;
  readonly failedAt?: FailedAt;
  readonly undoneBy?: UndoneBy;
  /** The code the program or the system ended with. */
  readonly code?: number;
  /** What was downloaded, and whether it was only the difference. */
  readonly bytes?: number;
  readonly whole?: boolean;
  readonly extra?: Extra;
}

/** How a release behaves in use, since the last one of these. */
export interface HealthEvent {
  readonly kind: "health";
  readonly order: number;
  readonly release: string;
  readonly opens: number;
  readonly crashes: number;
  readonly errors: number;
  readonly stalls: number;
  /** Of the slowest opening, in milliseconds. */
  readonly openMs: number;
  /** The most memory it used, in MB. */
  readonly memory: number;
  readonly extra?: Extra;
}

export type DeviceEvent = StepEvent | HealthEvent;
