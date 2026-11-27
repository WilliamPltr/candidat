// Public synthetic data shared by the actual Chromium and Firefox smoke runs.
export const campaignProfile = {
  identity: { firstName: 'Alex', lastName: 'CandidatTest', email: 'local-test@example.com', phone: '0639980037', phoneCountryCode: '+33' },
  education: [{ field: 'Finance', country: 'France', startDate: '2023-09', endDate: '2027-06', inProgress: true }],
  languages: [
    { language: 'French', level: 'Native', cefr: 'C2' },
    { language: 'English', level: 'Fluent', cefr: 'C1' },
    { language: 'Spanish', level: 'Intermediate', cefr: 'B2' },
  ],
  answers: { howDidYouHear: 'Company website', willingToRelocate: true, requiresSponsorship: true, availabilityStart: '2027-01-04', availabilityEnd: '2027-06-30', internshipDurationMonths: 6, internshipFullTime: true, internshipWeekdays: ['Monday','Tuesday','Wednesday','Thursday','Friday'] },
};
export const campaignDocuments = { cv: { name: 'CV_TEST.pdf', type: 'application/pdf', data: Buffer.from('%PDF-1.4 local test only').toString('base64') } };
