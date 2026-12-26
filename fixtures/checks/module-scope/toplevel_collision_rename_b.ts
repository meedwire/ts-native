export const SCOPE_PROBE_HEADER = 64;
export function scopeProbeReadB(): number { return SCOPE_PROBE_HEADER; }
export function scopeProbeBoxB(): { SCOPE_PROBE_HEADER: number } { return { SCOPE_PROBE_HEADER }; }
