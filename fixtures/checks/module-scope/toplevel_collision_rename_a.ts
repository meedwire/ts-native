export const SCOPE_PROBE_HEADER = 4;
export function scopeProbeReadA(): number { return SCOPE_PROBE_HEADER; }
export function scopeProbeBoxA(): { SCOPE_PROBE_HEADER: number } { return { SCOPE_PROBE_HEADER }; }
