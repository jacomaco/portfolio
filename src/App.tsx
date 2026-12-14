import Navigation from './components/Navigation';
import Hero from './components/Hero';
import About from './components/About';
import Experience from './components/Experience';
import Education from './components/Education';
import Skills from './components/Skills';
import Projects from './components/Projects';
// import Personal from './components/Personal';
import Contact from './components/Contact';
import WaveDivider from './components/WaveDivider';
import SmoothScroll from './components/SmoothScroll';
import './App.css';

function App() {
  return (
    <div className="app">
      <Navigation />
      <SmoothScroll>
        <main>
          <Hero />
          <About />
          <Experience />
          <WaveDivider upperColor="var(--color-bg-light)" lowerColor="var(--color-hero-start)" />
          <Education />
          <WaveDivider upperColor="var(--color-bg-light)" lowerColor="var(--color-hero-start)" flip={true} />
          <Skills />
          <WaveDivider upperColor="var(--color-bg-light)" lowerColor="var(--color-hero-start)" />
          {/* <Personal /> */}
          <Projects />
          <WaveDivider upperColor="var(--color-hero-start)" lowerColor="var(--color-coral-start)" />
          <Contact />
          <WaveDivider upperColor="var(--color-coral-start)" lowerColor="var(--color-bg-light)" />
        </main>
        <footer className="footer">
          <p>© {new Date().getFullYear()} Jacob Knuts Johansson. Alla rättigheter förbehållna.</p>
        </footer>
      </SmoothScroll>
    </div>
  );
}

export default App;
