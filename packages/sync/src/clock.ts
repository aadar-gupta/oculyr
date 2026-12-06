/** Milliseconds from one monotonic origin; a fake clock needs no browser globals. */
export type Clock = () => number

export const monotonicClock: Clock = () => performance.now()
