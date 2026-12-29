import { VulkanDevice } from "../src/vulkan/device.ts";
export function uploadRounds(): number { return VulkanDevice.shared === null ? -1 : VulkanDevice.shared.queue.rounds; }
