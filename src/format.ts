// Pure unit formatting for render paths, so viem stays in the lazy chunk.
// Mirrors viem formatUnits/formatEther output for the values shown here.
export function formatUnits(value: bigint, decimals: number): string {
  const neg = value < 0n;
  const digits = (neg ? -value : value).toString().padStart(decimals + 1, '0');
  const whole = digits.slice(0, digits.length - decimals) || '0';
  const frac = decimals ? digits.slice(digits.length - decimals).replace(/0+$/, '') : '';
  return `${neg ? '-' : ''}${whole}${frac ? '.' + frac : ''}`;
}
export const formatEther = (value: bigint): string => formatUnits(value, 18);
