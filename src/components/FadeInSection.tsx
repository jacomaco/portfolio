import type { ReactNode } from 'react';
import { useArrival } from './arrival';

/** Fades in when the reader and the camera are both there. */
const FadeInSection = ({ children }: { children: ReactNode }) => {
  const [ref, arrived] = useArrival<HTMLDivElement>();
  return (
    <div className={`fade-in-section ${arrived ? 'is-visible' : ''}`} ref={ref}>
      {children}
    </div>
  );
};

export default FadeInSection;
