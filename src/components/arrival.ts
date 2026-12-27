import { useEffect, useRef, useState } from 'react';
import { finds, stops } from './hero-scene/route';

// Where on the route the camera is. Unknown while there is no scene to wait for.
let camera: number | undefined;
const waiting = new Set<() => void>();

/** Called by the scene every frame, and with nothing when it goes away. */
export function reportCamera(u?: number) {
  camera = u;
  waiting.forEach(check => check());
}

/** Whether to show a text: once it is on screen and the camera has reached its place.
 *  It then stays until it has left the screen. */
export function useArrival<T extends HTMLElement>(find?: number) {
  const ref = useRef<T>(null);
  const [arrived, setArrived] = useState(false);

  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    const i = stops.findIndex(({ id }) => id === element.closest('section')?.id);
    // The reef lies straight below the island, so it is in view early on the way down.
    let first = 2 * i - (i === 1 ? 0.46 : 0.16);
    // On the way back the end of the text comes first, long before the place itself.
    let end = 2 * i + 1.45;
    if (find !== undefined) {
      const spot = 2 * i + find / (finds - 1);
      if (find > 0) first = spot - 0.1;
      if (find < finds - 1) end = spot + 0.24;
    }

    let onScreen = false;
    let shown = false;
    let patience = 0;
    const show = (value: boolean) => {
      shown = value;
      setArrived(value);
    };
    const check = () => {
      if (onScreen && !shown && (camera === undefined || i < 0 || (camera >= first && camera <= end))) show(true);
    };
    const observer = new IntersectionObserver(([entry]) => {
      onScreen = entry.isIntersecting;
      clearTimeout(patience);
      if (!onScreen) show(false);
      else {
        check();
        // The text keeps its place on the page. A slow scene may not hold it back.
        patience = window.setTimeout(() => show(true), 700);
      }
    });
    observer.observe(element);
    waiting.add(check);
    return () => {
      observer.disconnect();
      clearTimeout(patience);
      waiting.delete(check);
    };
  }, [find]);

  return [ref, arrived] as const;
}
