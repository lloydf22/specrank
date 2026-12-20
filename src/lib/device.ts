/**
 * Device / browser gate for assessment links. Pure so it can be unit tested; the lobby and exam page feed it
 * real browser values (see useDeviceCheck) and the begin route feeds it request headers.
 */

export type DeviceProblem = "mobile" | "browser" | "screen" | "window";

export interface DeviceInfo {
  userAgent: string;
  /** navigator.userAgentData?.mobile, or the Sec-CH-UA-Mobile header ("?1") on the server. */
  uaMobile?: boolean;
  /** navigator.maxTouchPoints. */
  touchPoints?: number;
  /** matchMedia("(pointer: coarse) and (hover: none)"): the primary input is a finger, not a mouse or trackpad. */
  coarsePointer?: boolean;
  screenWidth?: number;
  screenHeight?: number;
  innerWidth?: number;
}

/** Largest screen dimension must reach this; a phone in "desktop site" mode still reports a small screen. */
export const MIN_SCREEN_LONG_SIDE = 1024;
/** Narrowest usable browser window for the editor, instructions and test panes side by side. */
export const MIN_WINDOW_WIDTH = 900;

const MOBILE_UA = /Android|iPhone|iPad|iPod|Mobile|Windows Phone|BlackBerry|Opera Mini|IEMobile|Silk|Kindle|CrOS.*Tablet/i;

/** Phone or tablet. iPadOS reports a Macintosh user agent, so touch points identify it. */
export function isMobileDevice(d: DeviceInfo): boolean {
  if (d.uaMobile) return true;
  if (MOBILE_UA.test(d.userAgent)) return true;
  if (/Macintosh/.test(d.userAgent) && (d.touchPoints ?? 0) > 1) return true;
  if (d.coarsePointer) return true;
  return false;
}

/** Chrome, Edge and other Chromium browsers. Recording needs entire-screen capture, which only these confirm reliably. */
export function isChromiumBrowser(userAgent: string): boolean {
  if (/Firefox|FxiOS|Safari/.test(userAgent) && !/Chrome|Chromium|CriOS|Edg\//.test(userAgent)) return false;
  return /Chrome|Chromium|Edg\//.test(userAgent);
}

/** Why this device cannot take the assessment; empty = fine. `browser` only applies to recorded exams. */
export function deviceProblems(d: DeviceInfo, opts: { proctored: boolean; checkWindow?: boolean }): DeviceProblem[] {
  const out: DeviceProblem[] = [];
  if (isMobileDevice(d)) out.push("mobile");
  if (opts.proctored && !isChromiumBrowser(d.userAgent)) out.push("browser");
  if (d.screenWidth !== undefined && d.screenHeight !== undefined && Math.max(d.screenWidth, d.screenHeight) < MIN_SCREEN_LONG_SIDE) out.push("screen");
  if (opts.checkWindow && d.innerWidth !== undefined && d.innerWidth < MIN_WINDOW_WIDTH && !out.includes("mobile")) out.push("window");
  return out;
}

export const DEVICE_MESSAGE: Record<DeviceProblem, string> = {
  mobile: "Phones and tablets can't be used for this assessment. Open this link on a laptop or desktop computer.",
  browser: "Use a recent desktop version of Google Chrome or Microsoft Edge. Other browsers can't confirm the screen share this assessment needs.",
  screen: "This display is too small. Use a computer with a screen at least 1024 pixels wide.",
  window: "Your browser window is too narrow. Make it wider or maximize it.",
};

/** Server side: only what request headers can tell us. Returns true for a phone or tablet. */
export function requestIsMobile(headers: { get(name: string): string | null }): boolean {
  return isMobileDevice({ userAgent: headers.get("user-agent") ?? "", uaMobile: headers.get("sec-ch-ua-mobile") === "?1" });
}
