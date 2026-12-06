import {useEffect, useState} from "react";
import {usePageActivity} from "@/lib/use-page-activity";

/** The time, ticking every `every` ms while `active` and the window is visible. */
export function useNow(active: boolean, every = 1000) {
  const [now, setNow] = useState(() => Date.now());
  const visible = usePageActivity((state) => state.visible);
  useEffect(() => {
    if (!active || !visible) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), every);
    return () => clearInterval(timer);
  }, [active, every, visible]);
  return now;
}
