import { useState, useEffect, useRef } from 'react';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import ScrollProgress from './ScrollProgress';
import { scrollToSection } from './SmoothScroll';

gsap.registerPlugin(ScrollTrigger);

interface NavItem {
  id: string;
  label: string;
}

const navItems: NavItem[] = [
  { id: 'about', label: 'Om mig' },
  { id: 'experience', label: 'Erfarenhet' },
  { id: 'education', label: 'Utbildning' },
  { id: 'skills', label: 'Kunskaper' },
  { id: 'projects', label: 'Projekt' },
  { id: 'contact', label: 'Kontakt' },
];

const Navigation = () => {
  const [isOpen, setIsOpen] = useState(false);
  const menuToggle = useRef<HTMLButtonElement>(null);
  const [activeSection, setActiveSection] = useState('');
  const [theme, setTheme] = useState(() => {
    return localStorage.getItem('theme') || 'light';
  });

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    localStorage.setItem('theme', theme);
  }, [theme]);

  const toggleTheme = () => {
    setTheme(prev => (prev === 'light' ? 'dark' : 'light'));
  };

  useEffect(() => {
    const triggers = navItems.flatMap(({ id }) => {
      const section = document.getElementById(id);
      if (!section) return [];

      return [{
        id,
        trigger: ScrollTrigger.create({
          trigger: section,
          start: 'top 40%',
          end: 'bottom 40%',
          onToggle: (self) => {
            if (self.isActive) setActiveSection(id);
          },
          onLeaveBack: () => {
            if (id === 'about') setActiveSection('');
          },
        }),
      }];
    });

    // Sätt rätt sektion direkt vid omladdning mitt på sidan.
    const current = triggers.find(({ trigger }) => trigger.isActive);
    if (current) setActiveSection(current.id);

    return () => {
      triggers.forEach(({ trigger }) => trigger.kill());
    };
  }, []);

  const scrollTo = (event: React.MouseEvent<HTMLAnchorElement>) => {
    scrollToSection(event);
    if (!event.defaultPrevented) return;
    setIsOpen(false);
    setActiveSection(event.currentTarget.hash.slice(1));
  };

  return (
    <nav
      className="navbar"
      aria-label="Huvudmeny"
      onKeyDown={event => {
        if (isOpen && event.key === 'Escape') {
          setIsOpen(false);
          menuToggle.current?.focus();
        }
      }}
      onBlur={event => {
        if (!event.currentTarget.contains(event.relatedTarget)) setIsOpen(false);
      }}
    >
      <a className="skip-link" href="#hero" onClick={scrollTo}>Hoppa till innehållet</a>
      <ScrollProgress />
      <div className="nav-container">
        <a className="nav-home" href="#hero" onClick={scrollTo} aria-label="Jacob Knuts Johansson – till startsidan">
          <svg width="40" height="36" viewBox="0 0 40 36" aria-hidden="true">
            <path fill="var(--sun)" d="M5 19a15 15 0 0 1 30 0Z" />
            <path d="M2 23q5-2 12 0t13 0t11 0M7 29q4-1.6 10 0t15 0" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" />
          </svg>
          Jacob Knuts Johansson
        </a>
        {/* Desktop-meny */}
        <ul className="nav-links">
          {navItems.map((item) => (
            <li key={item.id}>
              <a
                href={`#${item.id}`}
                className={activeSection === item.id ? 'active' : ''}
                aria-current={activeSection === item.id ? 'location' : undefined}
                onClick={scrollTo}
              >
                {item.label}
              </a>
            </li>
          ))}
        </ul>

        <div className="nav-controls">
          <button onClick={toggleTheme} className="theme-toggle" aria-label={theme === 'light' ? 'Byt till mörkt tema' : 'Byt till ljust tema'}>
            {theme === 'light' ? (
              <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"></path>
              </svg>
            ) : (
              <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <circle cx="12" cy="12" r="4"></circle>
                <path d="M12 2v2"></path>
                <path d="M12 20v2"></path>
                <path d="m4.93 4.93 1.41 1.41"></path>
                <path d="m17.66 17.66 1.41 1.41"></path>
                <path d="M2 12h2"></path>
                <path d="M22 12h2"></path>
                <path d="m6.34 17.66-1.41 1.41"></path>
                <path d="m19.07 4.93-1.41 1.41"></path>
              </svg>
            )}
          </button>

          {/* Hamburgermeny för mobil */}
          <button
            ref={menuToggle}
            className={`nav-toggle ${isOpen ? 'open' : ''}`}
            onClick={() => setIsOpen(!isOpen)}
            aria-label={isOpen ? 'Stäng menyn' : 'Öppna menyn'}
            aria-expanded={isOpen}
            aria-controls="mobile-menu"
          >
            <svg viewBox="0 0 100 100" width="24" height="24" fill="currentColor">
              <rect className="line-1" y="10" width="100" height="10" rx="5"></rect>
              <rect className="line-2" y="45" width="100" height="10" rx="5"></rect>
              <rect className="line-3" y="80" width="100" height="10" rx="5"></rect>
            </svg>
          </button>
        </div>
      </div>

      {/* Mobil Dropdown-meny */}
      <div id="mobile-menu" className={`nav-mobile-menu ${isOpen ? 'open' : ''}`} inert={!isOpen}>
        <ul>
          {navItems.map((item) => (
            <li key={item.id}>
              <a
                href={`#${item.id}`}
                className={activeSection === item.id ? 'active' : ''}
                aria-current={activeSection === item.id ? 'location' : undefined}
                onClick={scrollTo}
              >
                {item.label}
              </a>
            </li>
          ))}
        </ul>
      </div>
    </nav>
  );
};

export default Navigation;
