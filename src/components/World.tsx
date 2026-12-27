import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import DepthGauge, { type Gauge } from './DepthGauge';
import SceneBoundary from './hero-scene/SceneBoundary';
import { last, poseAt, smooth, stops, type Journey } from './hero-scene/route';

const Sunset = lazy(() => import('./hero-scene/Sunset'));

const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
const stackedLayout = window.matchMedia('(max-width: 1024px)');

function useMedia(query: MediaQueryList) {
  const [matches, setMatches] = useState(query.matches);
  useEffect(() => {
    const update = () => setMatches(query.matches);
    query.addEventListener('change', update);
    return () => query.removeEventListener('change', update);
  }, [query]);
  return matches;
}

function useDarkTheme() {
  const [dark, setDark] = useState(() => localStorage.getItem('theme') === 'dark');
  useEffect(() => {
    const read = () => setDark(document.documentElement.dataset.theme === 'dark');
    const observer = new MutationObserver(read);
    observer.observe(document.documentElement, { attributeFilter: ['data-theme'] });
    read();
    return () => observer.disconnect();
  }, []);
  return dark;
}

// Depth only, for the gauge. The scene works out its own view from its real size.
const gaugeView = { slope: 0.42, aspect: 1.6, stacked: false, heroHeight: 3.2, heroPitch: 0 };

/** The scene behind the whole page. Every section is a place along one route, and
 *  the scroll position decides where on that route the camera is. */
const World = () => {
  const layer = useRef<HTMLDivElement>(null);
  const gauge = useRef<Gauge>(null);
  const journey = useRef<Journey>({ u: 0, overhang: 0, jumped: false, wake: () => {} });
  const reduced = useMedia(reducedMotion);
  const stacked = useMedia(stackedLayout);
  const dark = useDarkTheme();
  const [paused, setPaused] = useState(false);
  const [heroFrame, setHeroFrame] = useState<number>();
  // Text and layout come first, the graphics when the page has settled.
  const [ready, setReady] = useState(false);
  const still = reduced || paused;

  useEffect(() => {
    const frame = requestAnimationFrame(() => setTimeout(() => setReady(true), 0));
    return () => cancelAnimationFrame(frame);
  }, []);

  useLayoutEffect(() => {
    const world = layer.current!;
    const sections = stops.map(({ id }) => document.getElementById(id)!);
    // Where on the page each place begins and ends, and where it pauses in between
    let places: { from: number; to: number; rests: number[] }[] = [];
    let heroHeight = 0;
    let previous: number | undefined;

    const update = (self: ScrollTrigger) => {
      if (!places.length) return;
      const scroll = self.progress * (self.end - self.start);
      if (previous === undefined || Math.abs(scroll - previous) > 1.5 * innerHeight) journey.current.jumped = true;
      previous = scroll;
      let i = 0;
      while (i < last && scroll >= places[i + 1].from) i++;
      const { from, to, rests } = places[i];
      let u;
      if (scroll <= to || i === last) {
        let drift = Math.min(1, Math.max(0, (scroll - from) / Math.max(1, to - from)));
        if (rests.length > 1) {
          // Glide from one find to the next, and stay a while at each.
          let k = 0;
          while (k < rests.length - 2 && scroll > rests[k + 1]) k++;
          // Be there as the next card comes into view.
          const [leave, arrive] = stacked ? [0.2, 0.82] : [0.04, 0.57];
          const step = rests[k + 1] - rests[k];
          drift = (k + smooth(scroll, rests[k] + leave * step, rests[k] + arrive * step)) / (rests.length - 1);
        } else drift = smooth(drift);
        u = 2 * i + Math.min(0.9999, drift);
        if (still) u = 2 * i + (rests.length > 1 ? Math.min(0.9999, Math.round(drift * (rests.length - 1)) / (rests.length - 1)) : 0);
      } else {
        const t = (scroll - to) / (places[i + 1].from - to);
        u = still ? 2 * (t < 0.5 ? i : i + 1) + (t < 0.5 && rests.length > 1 ? 0.9999 : 0) : 2 * i + 1 + t;
      }
      const route = journey.current;
      // Without motion the view cuts between the places instead of travelling.
      if (still && u !== route.u) world.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 320, easing: 'ease-out' });
      route.u = u;
      route.overhang = Math.max(0, heroHeight - innerHeight - scroll);
      const pose = poseAt(u, gaugeView);
      world.dataset.zone = pose.y > 0 ? 'above' : 'below';
      gauge.current?.update(u, pose.y);
      route.wake();
    };

    const measure = (self: ScrollTrigger) => {
      const height = innerHeight;
      heroHeight = sections[0].offsetHeight;
      const range = self.end - self.start;
      places = sections.map((section, i) => {
        const top = section.offsetTop;
        const bottom = top + section.offsetHeight;
        // Arrive just as the text comes into view, and set off when its end does. On
        // small screens the text covers the place, so leave a little earlier.
        const from = i === 0 ? 0 : top - (i > 1 ? 0.82 : 0.3) * height;
        const to = i === last ? range : i === 0 ? 0.06 * height : bottom - (stacked ? 1.05 : 0.85) * height;
        const origin = section.getBoundingClientRect().top;
        const rests = [...section.querySelectorAll('[data-rest]')].map(element => {
          const box = element.getBoundingClientRect();
          // Beside the text on wide screens, in the gap above it on small ones
          return top + box.top - origin + (stacked ? -0.8 * height : box.height / 2 - height / 2);
        });
        return { from, to: Math.max(from + 1, to), rests };
      });
      // The opening composition fills the space below the hero copy.
      setHeroFrame(stacked ? Math.max(0.45 * height, 370) + 32 : undefined);
      update(self);
    };
    const trigger = ScrollTrigger.create({ start: 0, end: 'max', onUpdate: update, onRefresh: measure });
    measure(trigger);
    // Fonts and images change how far apart the places are.
    let cancelled = false;
    const refresh = () => { if (!cancelled) ScrollTrigger.refresh(); };
    window.addEventListener('load', refresh);
    document.fonts?.ready.then(refresh);
    return () => {
      cancelled = true;
      window.removeEventListener('load', refresh);
      trigger.kill();
    };
  }, [still, stacked]);

  const hint = useCallback((text: string | null) => {
    gauge.current?.hint(text);
    document.documentElement.classList.toggle('can-touch', !!text);
  }, []);

  return (
    <>
      <div ref={layer} className="world" data-zone="above" aria-hidden="true">
        {ready && (
          <SceneBoundary>
            <Suspense fallback={null}>
              <Sunset journey={journey} heroFrame={heroFrame} playing={!still} dark={dark} onHint={hint} />
            </Suspense>
          </SceneBoundary>
        )}
      </div>
      <DepthGauge ref={gauge} paused={paused} onPause={reduced ? undefined : () => setPaused(!paused)} />
    </>
  );
};

export default World;
