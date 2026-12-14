import FadeInSection from './FadeInSection';
import WaveDivider from './WaveDivider';

const About = () => {
  return (
    <section id="about" className="section">
      <FadeInSection>
        <div className="container">
          <div className="about-content">
            <div className="about-photo">
              <img
                src={`${import.meta.env.BASE_URL}portrait.webp`}
                srcSet={`${import.meta.env.BASE_URL}portrait-405.webp 405w, ${import.meta.env.BASE_URL}portrait.webp 810w`}
                sizes="(max-width: 760px) 260px, (max-width: 1136px) 30vw, 340px"
                width="810" height="900" loading="lazy" decoding="async" fetchPriority="low"
                alt="Illustrerat porträtt av Jacob Knuts Johansson" className="about-image"
              />
            </div>
            <div className="about-text">
              <h2 className="section-title" tabIndex={-1}>Om mig</h2>
              <p>
                Jag är en driven civilingenjörsstudent inom datateknik på KTH med en passion för modern webbutveckling och systemarkitektur.
                Genom min senaste erfarenhet som fullstack-utvecklare på Starmatch har jag praktisk vana av att bygga avancerade applikationer med MERN-stacken,
                där jag fokuserat på allt från säkerhetsarkitektur och GDPR-efterlevnad till molnbaserade lösningar.
              </p>
              <p>
                Med en bakgrund som både lärare och egenföretagare kombinerar jag teknisk problemlösning med en stark förmåga att
                kommunicera komplexa koncept och ta ett helhetsansvar. Jag drivs av att ständigt utvecklas, lära mig nya tekniker
                och att bidra i team som skapar innovativa lösningar med användaren i fokus.
              </p>
            </div>
          </div>
        </div>
      </FadeInSection>
      <WaveDivider upperColor="var(--color-bg-light)" lowerColor="transparent" flip />
    </section>
  );
};

export default About;
