import type { Doorbell } from '../../src/live/doorbell';

// Remembers who it rang for.
export function createFakeDoorbell(): Doorbell & { rings: string[][] } {
  const rings: string[][] = [];
  return { rings, ring: (userIds) => void rings.push(userIds) };
}
