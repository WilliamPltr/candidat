import { readFileSync } from "node:fs";
import { JSDOM } from "jsdom";

// Loads an HTML page and exposes its window globals so content modules can run in Node.
export function loadHtml(html, { scripts = true } = {}) {
  const dom = new JSDOM(html, {
    url: "https://jobs.example.com/apply?token=secret#frag",
    runScripts: scripts ? "dangerously" : undefined,
    pretendToBeVisual: true,
  });
  globalThis.window = dom.window;
  globalThis.document = dom.window.document;
  globalThis.location = dom.window.location;
  globalThis.NodeFilter = dom.window.NodeFilter;
  return dom.window;
}

export function loadPage(name) {
  return loadHtml(readFileSync(new URL(`./pages/${name}`, import.meta.url), "utf8"));
}

export const profile = {
  identity: {
    firstName: "Alex", lastName: "Martin", fullName: "Alex Martin", email: "alex@example.com", phone: "0600000000",
    phoneCountryCode: "+33", dateOfBirth: "2003-05-17", nationality: ["French"], gender: null,
  },
  address: { street: "1 rue Test", city: "Paris", postalCode: "75001", region: "Nouvelle-Aquitaine", department: "Paris", country: "France" },
  links: { linkedin: "https://linkedin.com/in/alex", github: "https://github.com/alex", website: null },
  education: [{ school: "Test School", degree: "BSc", field: "Data", startDate: "2023-09", endDate: "2027-06", expectedGraduation: "2027-06" }],
  experience: [],
  languages: [{ language: "French", level: "Native" }, { language: "English", level: "Fluent" }],
  skills: [],
  answers: {
    workAuthorizationEU: true, workAuthorizationUK: false, workAuthorizationSwitzerland: true, workAuthorizationUS: false,
    requiresSponsorshipEU: false, requiresSponsorshipUK: true, requiresSponsorshipSwitzerland: false, requiresSponsorshipUS: true,
    availabilityStart: "<A COMPLETER, YYYY-MM>", howDidYouHear: "Company website", hasCampusAddress: false, startedUniversity: true,
  },
};
