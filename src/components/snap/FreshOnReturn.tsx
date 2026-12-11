"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef } from "react";

/**
 * Next keeps a screen the person has left mounted but hidden (cacheComponents uses <Activity>), so Back shows it as it was:
 * a case screen whose step is already done, with its button live. When the screen shows again, read it again; the server
 * then sends the person on to the screen the case is at. The first showing reads nothing extra.
 */
export function FreshOnReturn() {
  const router = useRouter();
  const shown = useRef(false);
  useEffect(() => {
    if (shown.current) router.refresh();
    shown.current = true;
  }, [router]);
  return null;
}
