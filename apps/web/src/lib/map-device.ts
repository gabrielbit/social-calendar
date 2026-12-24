export type MapDevice = "ios" | "android" | "other";

/** iPadOS se presenta como Mac, pero es el único Mac con pantalla táctil. */
export function mapDevice(userAgent: string, maxTouchPoints = 0): MapDevice {
  if (/iPhone|iPad|iPod/i.test(userAgent)) return "ios";
  if (/Macintosh/i.test(userAgent) && maxTouchPoints > 1) return "ios";
  if (/Android/i.test(userAgent)) return "android";
  return "other";
}
