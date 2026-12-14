import { useEffect, useRef } from 'react';

const visibility = new IntersectionObserver(entries => {
  for (const entry of entries) {
    entry.target.classList.toggle('in-view', entry.isIntersecting);
  }
});

interface WaveDividerProps {
  upperColor: string;
  lowerColor: string;
  flip?: boolean;
}

const WaveDivider = ({ upperColor, lowerColor, flip = false }: WaveDividerProps) => {
  const wave = useRef<SVGSVGElement>(null);
  useEffect(() => {
    const element = wave.current!;
    visibility.observe(element);
    return () => visibility.unobserve(element);
  }, []);

  return (
    <div className="wave-divider-container" style={{ backgroundColor: lowerColor }}>
      <svg
        ref={wave}
        aria-hidden="true"
        className={`wave-svg ${flip ? 'wave-flip' : ''}`}
        data-name="Layer 1"
        xmlns="http://www.w3.org/2000/svg"
        viewBox="0 -5 1200 130"
        preserveAspectRatio="none"
      >
        <path d="M 0 60 Q 150 35 300 60 T 600 60 T 900 60 T 1200 60 V -5 H 0 Z" fill={upperColor} />
      </svg>
    </div>
  );
};

export default WaveDivider;
