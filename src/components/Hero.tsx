import { lazy, Suspense, useState, useEffect, useRef } from 'react';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import WaveDivider from './WaveDivider';
import { scrollToSection } from './SmoothScroll';
import SceneBoundary from './hero-scene/SceneBoundary';

const words: string[] = ['Fullstack Developer', 'MERN-specialist', 'Kreativ Problemlösare'];

const Sunset = lazy(() => import('./hero-scene/Sunset'));

function HeroBackground() {
  const progress = useRef(0);
  // Don't fetch Three.js for visits that start further down the page.
  const [visible, setVisible] = useState<boolean | null>(null);
  useEffect(() => {
    const hero = document.getElementById('hero')!;
    const observer = new IntersectionObserver(([entry]) => {
      setVisible(previous => entry.isIntersecting || (previous === null ? null : false));
    });
    observer.observe(hero);
    const trigger = ScrollTrigger.create({
      trigger: hero,
      start: 'top top',
      end: 'bottom top',
      onUpdate: self => { progress.current = self.progress; },
    });
    progress.current = trigger.progress;
    return () => {
      observer.disconnect();
      trigger.kill();
    };
  }, []);

  if (visible === null) return null;
  return (
    <SceneBoundary>
      <Suspense fallback={null}>
        <Sunset heroProgress={progress} visible={visible} />
      </Suspense>
    </SceneBoundary>
  );
}

const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

function HeroRole() {
  const [reduced, setReduced] = useState(reducedMotion.matches);
  const [index, setIndex] = useState(0);
  const [length, setLength] = useState(0);
  const [deleting, setDeleting] = useState(false);
  const word = words[index];

  useEffect(() => {
    const update = () => setReduced(reducedMotion.matches);
    reducedMotion.addEventListener('change', update);
    return () => reducedMotion.removeEventListener('change', update);
  }, []);

  useEffect(() => {
    if (reduced) return;
    const complete = !deleting && length === word.length;
    const delay = complete ? 1500 : deleting ? 50 : length === 0 ? 500 : 150;
    const timer = window.setTimeout(() => {
      if (complete) {
        setDeleting(true);
      } else if (deleting && length === 1) {
        setDeleting(false);
        setIndex((index + 1) % words.length);
        setLength(0);
      } else {
        setLength(length + (deleting ? -1 : 1));
      }
    }, delay);
    return () => window.clearTimeout(timer);
  }, [reduced, word, length, deleting, index]);

  return (
    <p className="hero-typing-container">
      Jag är en <span className="sr-only">{words[0]}</span>
      <span className="hero-typed-text" aria-hidden="true">{reduced ? words[0] : word.slice(0, length)}</span>
      {!reduced && <span className="hero-cursor" aria-hidden="true">|</span>}
    </p>
  );
}

const Hero = () => {
  return (
    <section id="hero" className="section">
      <div className="container">
        <h1 className="hero-title" tabIndex={-1}>Jacob Knuts Johansson</h1>
        <HeroRole />

        <p className="hero-location">
          <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z"></path>
            <circle cx="12" cy="10" r="3"></circle>
          </svg>
          Stockholm
        </p>
        <p className="hero-tagline">
          Bygger moderna, säkra och skalbara webbapplikationer med användaren i fokus
        </p>

        <div className="hero-cta-group">
          <p className="cta-label">Låt oss skapa något fantastiskt</p>
          <div className="hero-buttons">
            <a href="#projects" className="btn btn-primary" onClick={scrollToSection}>Se Projekt</a>
            <a href="#contact" className="btn btn-secondary" onClick={scrollToSection}>Kontakta Mig</a>
          </div>
        </div>
      </div>
      <HeroBackground />
      <WaveDivider upperColor="transparent" lowerColor="var(--color-coral-start)" fillBottom={true} className="hero-wave" />
    </section>
  );
};

export default Hero;
