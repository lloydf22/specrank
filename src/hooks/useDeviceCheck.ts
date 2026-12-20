"use client";

import { useEffect, useState } from "react";
import { deviceProblems, type DeviceInfo, type DeviceProblem } from "@/lib/device";

function readDevice(): DeviceInfo {
  const nav = navigator as Navigator & { userAgentData?: { mobile?: boolean } };
  return {
    userAgent: navigator.userAgent,
    uaMobile: nav.userAgentData?.mobile,
    touchPoints: navigator.maxTouchPoints,
    coarsePointer: window.matchMedia?.("(pointer: coarse) and (hover: none)").matches,
    screenWidth: window.screen.width,
    screenHeight: window.screen.height,
    innerWidth: window.innerWidth,
  };
}

/**
 * Problems with this device for taking the assessment. `null` until mounted (the server cannot see the browser),
 * then re-evaluated on resize so widening the window clears the "window too narrow" notice.
 */
export function useDeviceCheck(proctored: boolean, checkWindow: boolean): DeviceProblem[] | null {
  const [problems, setProblems] = useState<DeviceProblem[] | null>(null);
  useEffect(() => {
    const run = () => setProblems(deviceProblems(readDevice(), { proctored, checkWindow }));
    run();
    window.addEventListener("resize", run);
    return () => window.removeEventListener("resize", run);
  }, [proctored, checkWindow]);
  return problems;
}
