// Owned by one swapchain image's immutable default view. A different pass
// must use a transient framebuffer: the first may still be in a recorded pass.
export class VulkanImageFramebuffer {
  pass: number;
  handle: number;

  constructor() {
    this.pass = 0;
    this.handle = 0;
  }

  lookup(pass: number): number {
    return this.pass === pass ? this.handle : 0;
  }

  retain(pass: number, handle: number): boolean {
    if (this.handle !== 0) return false;
    this.pass = pass;
    this.handle = handle;
    return true;
  }

  take(): number {
    const handle = this.handle;
    this.handle = 0;
    this.pass = 0;
    return handle;
  }
}
