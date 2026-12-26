// One primary command buffer per device. Only completed submissions can
// populate this slot. Taking a handle transfers it to exactly one encoder.
export class VulkanCompletedCommandSlot {
  handle: number;

  constructor() {
    this.handle = 0;
  }

  take(): number {
    const handle = this.handle;
    this.handle = 0;
    return handle;
  }

  retain(handle: number): boolean {
    if (this.handle !== 0) return false;
    this.handle = handle;
    return true;
  }
}
