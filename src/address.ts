/**
 * Recipient address guard, pure and unit tested.
 * Audit A-01/A-02: a launch must never lock fees to a demo treasury or to
 * the zero address. Every recipient the creator types (treasury, vesting
 * recipient, delegate, new creator) must be a real non-zero address.
 */

export const ZERO_ADDRESS = '0x0000000000000000000000000000000000000000';

export function isNonZeroAddress(value: string | undefined | null): boolean {
  return !!value && /^0x[0-9a-fA-F]{40}$/.test(value.trim()) && value.trim().toLowerCase() !== ZERO_ADDRESS;
}

/** Stored treasury from older builds may be the demo address; treat as unset. */
export function sanitizeStoredTreasury(stored: string | undefined | null, demoTreasury: string): string {
  if (!isNonZeroAddress(stored)) return '';
  if (stored!.trim().toLowerCase() === demoTreasury.toLowerCase()) return '';
  return stored!.trim();
}
