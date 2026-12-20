import { describe, expect, it } from "vitest";
import { deviceProblems, isChromiumBrowser, requestIsMobile } from "@/lib/device";

const CHROME_WIN = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36";
const EDGE = CHROME_WIN + " Edg/126.0.0.0";
const FIREFOX = "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:127.0) Gecko/20100101 Firefox/127.0";
const SAFARI_MAC = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Safari/605.1.15";
const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1";
const ANDROID_CHROME = "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36";
const desk = { screenWidth: 1920, screenHeight: 1080, innerWidth: 1400 };

describe("device gate", () => {
  it("passes desktop Chrome and Edge, recorded or not", () => {
    for (const ua of [CHROME_WIN, EDGE]) {
      expect(deviceProblems({ userAgent: ua, ...desk }, { proctored: true, checkWindow: true })).toEqual([]);
      expect(deviceProblems({ userAgent: ua, ...desk }, { proctored: false, checkWindow: true })).toEqual([]);
    }
  });
  it("blocks phones and tablets", () => {
    expect(deviceProblems({ userAgent: IPHONE, screenWidth: 390, screenHeight: 844 }, { proctored: false })).toContain("mobile");
    expect(deviceProblems({ userAgent: ANDROID_CHROME, uaMobile: true, ...desk }, { proctored: false })).toContain("mobile");
  });
  it("catches 'request desktop site' on a phone via touch and screen size", () => {
    const desktopModePhone = { userAgent: CHROME_WIN, coarsePointer: true, screenWidth: 412, screenHeight: 915, innerWidth: 980 };
    const p = deviceProblems(desktopModePhone, { proctored: false, checkWindow: true });
    expect(p).toContain("mobile");
    expect(p).toContain("screen");
  });
  it("catches iPadOS, which reports a Mac user agent", () => {
    expect(deviceProblems({ userAgent: SAFARI_MAC, touchPoints: 5, ...desk }, { proctored: false })).toContain("mobile");
    expect(deviceProblems({ userAgent: SAFARI_MAC, touchPoints: 0, ...desk }, { proctored: false })).toEqual([]);
  });
  it("a touchscreen laptop with a mouse/trackpad is fine", () => {
    expect(deviceProblems({ userAgent: CHROME_WIN, touchPoints: 10, coarsePointer: false, ...desk }, { proctored: true })).toEqual([]);
  });
  it("requires Chromium only for recorded exams", () => {
    expect(isChromiumBrowser(FIREFOX)).toBe(false);
    expect(isChromiumBrowser(SAFARI_MAC)).toBe(false);
    expect(deviceProblems({ userAgent: FIREFOX, ...desk }, { proctored: true })).toEqual(["browser"]);
    expect(deviceProblems({ userAgent: FIREFOX, ...desk }, { proctored: false })).toEqual([]);
  });
  it("flags a narrow window only when asked", () => {
    const narrow = { userAgent: CHROME_WIN, screenWidth: 1920, screenHeight: 1080, innerWidth: 700 };
    expect(deviceProblems(narrow, { proctored: false, checkWindow: true })).toEqual(["window"]);
    expect(deviceProblems(narrow, { proctored: false, checkWindow: false })).toEqual([]);
  });
  it("reads server request headers", () => {
    const h = (o: Record<string, string>) => ({ get: (n: string) => o[n.toLowerCase()] ?? null });
    expect(requestIsMobile(h({ "user-agent": IPHONE }))).toBe(true);
    expect(requestIsMobile(h({ "user-agent": CHROME_WIN, "sec-ch-ua-mobile": "?1" }))).toBe(true);
    expect(requestIsMobile(h({ "user-agent": CHROME_WIN, "sec-ch-ua-mobile": "?0" }))).toBe(false);
    expect(requestIsMobile(h({}))).toBe(false);
  });
});
