import FadeInSection from './FadeInSection';

const skills = {
  Programmeringsspråk: ['JavaScript (ES6+)', 'TypeScript', 'Java', 'Python', 'C', 'Go'],
  Frontend: ['React', 'React Query (TanStack Query)', 'HTML/CSS', 'Tailwind CSS', 'React Router', 'Eleventy (11ty)', 'Nunjucks', 'Markdown'],
  'Backend och API': ['Node.js', 'Express', 'REST APIs', 'MVC'],
  'Databas och moln': ['SQL', 'MongoDB Atlas', 'Mongoose ODM', 'Google Cloud Storage'],
  Verktyg: ['Git/GitHub', 'Vite', 'JWT', 'Bcrypt', 'GitHub Actions', 'GitHub Pages', 'Pages CMS', 'Pagefind', 'sharp', 'Cloudflare'],
  Koncept: ['OOP', 'SOLID', 'SDLC', 'Agile', 'Deklarativ programmering', 'SPA-arkitektur', 'GDPR', 'CI/CD', 'Tillgänglighet (WCAG)', 'Statisk webbgenerering']
};

const Skills = () => {
  return (
    <section id="skills" className="section place place-left">
      <FadeInSection>
        <div className="container panel">
          <h2 className="section-title" tabIndex={-1}>Kunskaper och tekniker</h2>
          <div className="skills-grid">
            {Object.entries(skills).map(([category, items], index) => (
              // Each group has a coral colony of its own colour in the scene.
              <div className="skill-category" key={category} data-colony={index}>
                <h3>{category}</h3>
                <ul className="skill-tags">
                  {items.map(skill => <li key={skill}>{skill}</li>)}
                </ul>
              </div>
            ))}
          </div>
        </div>
      </FadeInSection>
    </section>
  );
};

export default Skills;
