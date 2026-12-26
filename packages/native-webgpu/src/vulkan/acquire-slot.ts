// Only one submission may be pending. When the next submit drains it, its
// wait has consumed the semaphore that rotates back into the next slot.
export class VulkanAcquireSlots {
  next: number;
  spare: number;
  image: number;

  constructor() {
    this.next = 0;
    this.spare = 0;
    this.image = -1;
  }

  reserve(index: number): boolean {
    if (this.image >= 0 || index < 0) return false;
    this.image = index;
    return true;
  }

  submitWait(): boolean {
    if (this.image < 0) return false;
    const consumed = this.next;
    this.next = this.spare;
    this.spare = consumed;
    this.image = -1;
    return true;
  }
}
