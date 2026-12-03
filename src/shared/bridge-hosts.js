// Sites where the Candidat panel (src/bridge/bridge.js) shows up once "Pilotage par Claude" is on:
// the application systems of docs/portals.md, plus the sites the user adds in the options.
export const BRIDGE_KEY = "bridge"; // storage: { enabled: boolean, extraHosts: string[] }
export const BRIDGE_SCRIPT_ID = "candidat-bridge";

export const ATS_ORIGINS = [
  "https://*.greenhouse.io/*",
  "https://jobs.lever.co/*",
  "https://jobs.eu.lever.co/*",
  "https://jobs.ashbyhq.com/*",
  "https://apply.workable.com/*",
  "https://*.myworkdayjobs.com/*",
  "https://*.myworkdaysite.com/*",
  "https://jobs.smartrecruiters.com/*",
  "https://*.icims.com/*",
  "https://*.oraclecloud.com/*",
  "https://*.taleo.net/*",
  "https://*.successfactors.com/*",
  "https://*.successfactors.eu/*",
  "https://*.tal.net/*",
  "https://*.avature.net/*",
  "https://*.csod.com/*",
  "https://*.jobvite.com/*",
  "https://*.bamboohr.com/*",
  "https://*.recruitee.com/*",
  "https://*.teamtailor.com/*",
  "https://*.eightfold.ai/*",
  "https://*.phenompeople.com/*",
  "https://*.jobteaser.com/*",
  "https://www.welcometothejungle.com/*",
];

// "careers.example.com" or a full address -> "https://careers.example.com/*"; null when not a host.
export function originPattern(text) {
  let host = String(text ?? "").trim().toLowerCase();
  if (!host) return null;
  try {
    if (/^https?:\/\//.test(host)) host = new URL(host).hostname;
  } catch {
    return null;
  }
  host = host.replace(/\/.*$/, "");
  if (!/^(\*\.)?[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(host)) return null;
  return `https://${host}/*`;
}

export function bridgeOrigins(extraHosts = []) {
  const extra = extraHosts.map(originPattern).filter(Boolean);
  return [...new Set([...ATS_ORIGINS, ...extra])];
}
