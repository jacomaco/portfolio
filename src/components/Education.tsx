import FadeInSection from './FadeInSection';

interface EducationItem {
  degree: string;
  school: string;
  period: string;
  details: string;
}

const education: EducationItem[] = [
  {
    degree: 'Civilingenjörsprogrammet i datateknik',
    school: 'KTH (Kungliga Tekniska Högskolan)',
    period: 'Pågående',
    details: 'Utbildningen ger en bred grund inom datateknik, inklusive programmering, systemutveckling och teknisk arkitektur.'
  },
  {
    degree: 'Naturvetenskapsprogrammet',
    school: 'Nacka Gymnasium',
    period: 'Avslutad',
    details: 'Gymnasieutbildning med inriktning mot naturvetenskap och matematik.'
  }
];

const Education = () => {
  return (
    <section id="education" className="section place place-right">
      <FadeInSection>
        <div className="container panel panel-paper">
          <h2 className="section-title" tabIndex={-1}>Utbildning</h2>
          <div className="education-grid">
            {education.map((edu, index) => (
              <div key={index} className="education-card">
                <span className="education-period">{edu.period}</span>
                <h3 className="education-degree">{edu.degree}</h3>
                <span className="education-school">{edu.school}</span>
                <p className="education-details">{edu.details}</p>
              </div>
            ))}
          </div>
        </div>
      </FadeInSection>
    </section>
  );
};

export default Education;
