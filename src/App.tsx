import Navigation from './components/Navigation';
import Hero from './components/Hero';
import About from './components/About';
import Experience from './components/Experience';
import Education from './components/Education';
import Skills from './components/Skills';
import Projects from './components/Projects';
// import Personal from './components/Personal';
import Contact from './components/Contact';
import SmoothScroll from './components/SmoothScroll';
import World from './components/World';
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
          <Education />
          <Skills />
          {/* <Personal /> */}
          <Projects />
          <Contact />
        </main>
        <footer className="footer">
          <p>© {new Date().getFullYear()} Jacob Knuts Johansson. Alla rättigheter förbehållna.</p>
        </footer>
      </SmoothScroll>
      {/* After the sections, since it measures them. The CSS puts it behind the page. */}
      <World />
    </div>
  );
}

export default App;
