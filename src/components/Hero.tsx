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

const Hero = () => {
  const [text, setText] = useState('');
  const [isDeleting, setIsDeleting] = useState(false);
  const [loopNum, setLoopNum] = useState(0);
  const [typingSpeed, setTypingSpeed] = useState(150);

  useEffect(() => {
    const handleType = () => {
      const i = loopNum % words.length;
      const fullText = words[i];

      setText(isDeleting
        ? fullText.substring(0, text.length - 1)
        : fullText.substring(0, text.length + 1)
      );

      setTypingSpeed(isDeleting ? 50 : 150);

      if (!isDeleting && text === fullText) {
        setTimeout(() => setIsDeleting(true), 1500);
      } else if (isDeleting && text === '') {
        setIsDeleting(false);
        setLoopNum(loopNum + 1);
        setTypingSpeed(500);
      }
    };

    const ticker = setTimeout(() => {
      handleType();
    }, typingSpeed);

    return () => clearTimeout(ticker);
  }, [text, isDeleting, typingSpeed, loopNum]);

  return (
    <section id="hero" className="section">
      <div className="container">
        <h1 className="hero-title">Jacob Knuts Johansson</h1>

        <h2 className="hero-typing-container">
          Jag är en <span className="hero-typed-text">{text}</span>
          <span className="hero-cursor">|</span>
        </h2>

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
