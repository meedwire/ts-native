/** What `cpus()` and `networkInterfaces()` give, as in Node. */
export interface __NtscOsCpu {
  model: string;
  /** Megahertz; 0 when the system does not say. */
  speed: number;
  /** Milliseconds since the system started. */
  times: { user: number; nice: number; sys: number; idle: number; irq: number };
}

export interface __NtscOsAddress {
  address: string;
  netmask: string;
  family: string;
  mac: string;
  internal: boolean;
  cidr: string | null;
  /** Only in IPv6. */
  scopeid?: number;
}
