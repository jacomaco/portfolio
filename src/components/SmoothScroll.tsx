import { useLayoutEffect, type MouseEvent, type ReactNode } from 'react';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { ScrollSmoother } from 'gsap/ScrollSmoother';

gsap.registerPlugin(ScrollTrigger, ScrollSmoother);

const NAV_OFFSET = 80;

// Use layout coordinates, not the animated transform.
const sectionTop = (section: HTMLElement) => Math.max(0, section.offsetTop - NAV_OFFSET);

const SmoothScroll = ({ children }: { children: ReactNode }) => {
  useLayoutEffect(() => {
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
    // Recreate the wrapper too: smooth(0) alone leaves its fixed transform in place.
    const createSmoother = () => ScrollSmoother.create({
      wrapper: '#smooth-wrapper',
      content: '#smooth-content',
      smooth: reduced.matches ? 0 : 1.2,
      effects: false,
      // Section links own both focus and scroll; don't recenter their headings.
      onFocusIn: (_, event) => !(event.target instanceof HTMLHeadingElement),
      // Avrunda innehållets translation till hela pixlar. Annars ritas
      // #smooth-content om på bråkdelspixlar varje frame, vilket får
      // vågkanter och sektionsgränser att skälva (subpixel-resampling).
      // Finns i ScrollSmoother men saknas i typdefinitionerna.
      wholePixels: true,
    } as ScrollSmoother.Vars);

    let smoother = createSmoother();
    const syncMotion = () => {
      const position = smoother.scrollTop();
      smoother.kill();
      smoother = createSmoother();
      smoother.scrollTo(position, false);
    };
    reduced.addEventListener('change', syncMotion);
    return () => {
      reduced.removeEventListener('change', syncMotion);
      smoother.kill();
    };
  }, []);

  return (
    <div id="smooth-wrapper">
      <div id="smooth-content">{children}</div>
    </div>
  );
};

const fadeTo = async (smoother: ScrollSmoother, top: number) => {
  const layers = document.querySelectorAll('.world, #smooth-wrapper');
  const out = [...layers].map(layer => layer.animate({ opacity: [1, 0] }, { duration: 200, easing: 'ease-in', fill: 'forwards' }));
  await Promise.allSettled(out.map(animation => animation.finished));
  smoother.scrollTo(top, false);
  layers.forEach((layer, i) => {
    out[i].cancel();
    layer.animate({ opacity: [0, 1] }, { duration: 420, easing: 'ease-out' });
  });
};

export const scrollToSection = (event: MouseEvent<HTMLAnchorElement>) => {
  if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey || event.button !== 0) return;

  const target = document.getElementById(event.currentTarget.hash.slice(1));
  if (!target) return;

  // Native fragment jumps can scroll the fixed wrapper independently of ScrollSmoother.
  event.preventDefault();
  target.querySelector<HTMLElement>('h1, h2')?.focus({ preventScroll: true });
  const smoother = ScrollSmoother.get();
  const animate = !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (smoother) {
    const top = sectionTop(target);
    // Rushing past every place on the way would only be a blur. Fade over instead.
    if (animate && Math.abs(top - smoother.scrollTop()) > 2.6 * window.innerHeight) fadeTo(smoother, top);
    else smoother.scrollTo(top, animate);
    return;
  }

  window.scrollTo({
    top: target.getBoundingClientRect().top + window.scrollY - NAV_OFFSET,
    behavior: animate ? 'smooth' : 'instant',
  });
};

export default SmoothScroll;
