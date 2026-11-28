// Application forms embedded in a frame of the career page (Greenhouse, Lever, iCIMS...): the frames
// that may hold one, biggest first. The background then fills the frame with the most fields.

// Registrable domains of application systems, by family.
const ATS_DOMAINS = [
  // Large international suites
  "myworkdayjobs.com", "myworkday.com", "myworkdaysite.com", "successfactors.com", "successfactors.eu", "sapsf.com", "sapsf.eu",
  "oraclecloud.com", "taleo.net", "icims.com", "brassring.com", "csod.com", "cornerstoneondemand.com", "avature.net",
  "eightfold.ai", "phenompeople.com", "ultipro.com", "ukg.net",
  // Startup and scale-up ATS
  "greenhouse.io", "lever.co", "ashbyhq.com", "smartrecruiters.com", "workable.com", "jobvite.com", "bamboohr.com",
  "recruitee.com", "teamtailor.com", "personio.de", "personio.com", "pinpointhq.com", "breezy.hr", "jazzhr.com",
  "applytojob.com", "rippling.com", "dover.com", "comeet.com", "freshteam.com", "zohorecruit.com",
  // French and European career platforms
  "welcometothejungle.com", "jobteaser.com", "talent-soft.com", "talentsoft.com", "digitalrecruiters.com",
  "flatchr.io", "beetween.com", "cegid.com", "jobaffinity.fr", "softgarden.io", "softgarden.de",
];
// Frames that are never a form: advertising, analytics, video, social, chat, consent, captcha, payment.
const NEVER_A_FORM = {
  ads: ["doubleclick.net", "googlesyndication.com", "googleadservices.com", "googletagmanager.com", "google-analytics.com",
    "amazon-adsystem.com", "adnxs.com", "criteo.com", "criteo.net", "taboola.com", "outbrain.com"],
  analytics: ["hotjar.com", "clarity.ms", "newrelic.com", "sentry.io", "segment.com", "mixpanel.com"],
  video: ["youtube.com", "youtube-nocookie.com", "vimeo.com", "wistia.com", "wistia.net", "vidyard.com", "brightcove.net", "loom.com", "dailymotion.com"],
  social: ["facebook.com", "facebook.net", "instagram.com", "twitter.com", "x.com", "linkedin.com", "tiktok.com", "spotify.com", "soundcloud.com"],
  chat: ["intercom.io", "intercomcdn.com", "drift.com", "zendesk.com", "zdassets.com", "livechatinc.com", "tawk.to", "crisp.chat",
    "hubspot.com", "hsforms.com", "tidio.co", "olark.com", "qualified.com"],
  consent: ["onetrust.com", "cookielaw.org", "cookiebot.com", "trustarc.com", "didomi.io", "axept.io", "usercentrics.eu"],
  captcha: ["recaptcha.net", "hcaptcha.com", "challenges.cloudflare.com"],
  other: ["stripe.com", "paypal.com", "calendly.com", "gstatic.com", "googleapis.com", "glassdoor.com", "indeed.com", "disqus.com"],
};
const DENIED_DOMAINS = Object.values(NEVER_A_FORM).flat();

const onDomain = (host, domains) => domains.some((d) => host === d || host.endsWith(`.${d}`));

// Words in an unknown frame's address or title that say it is an application, and words that say
// it is something else.
const APPLICATION_WORDS = /\b(apply|application|applicant|candidat\w*|postul\w*|careers?|carrieres?|jobs?|emplois?|offres?|recrut\w*|recruit\w*|requisition|hiring|vacanc\w*|talent)\b/i;
const OTHER_WORDS = /\b(chat|messenger|video|player|map|maps|calendar|agenda|schedul\w*|cookies?|consent|captcha|ads?|advert\w*|tracking|analytics|share|social|reviews?|avis)\b/i;
const MIN_WIDTH = 300;
const MIN_HEIGHT = 200;

// "ats" (a known application system), "form" (an unknown frame that says it is an application), or null.
export function classifyFrame({ src, base, topOrigin, visible, width, height, id = "", name = "", title = "" }) {
  let url;
  try {
    url = new URL(src, base);
  } catch {
    return null;
  }
  if (!/^https?:$/.test(url.protocol) || url.origin === topOrigin) return null;
  if (!visible || width < MIN_WIDTH || height < MIN_HEIGHT) return null;
  const host = url.hostname.toLowerCase();
  if (onDomain(host, DENIED_DOMAINS) || /(^|\.)google\.[a-z.]+$/.test(host) && !/^\/forms\b/.test(url.pathname)) return null;
  // Greenhouse's embed keeps its own id on the frame of the career site.
  if (onDomain(host, ATS_DOMAINS) || id === "grnhse_iframe") return "ats";
  const said = `${url.pathname} ${url.search} ${id} ${name} ${title}`.replace(/[_\-/?=&.+]+/g, " ");
  return APPLICATION_WORDS.test(said) && !OTHER_WORDS.test(said) ? "form" : null;
}

// Origins of the frames of this page that may hold the application, biggest first (a known
// application system before any other).
export function frameHints(doc = document) {
  const topOrigin = doc.location?.origin ?? "";
  const best = new Map();
  for (const frame of doc.querySelectorAll("iframe[src], frame[src]")) {
    const rect = frame.getBoundingClientRect();
    const visible = typeof frame.checkVisibility === "function" ? frame.checkVisibility({ visibilityProperty: true }) : true;
    const kind = classifyFrame({ src: frame.getAttribute("src"), base: doc.baseURI, topOrigin, visible, width: rect.width, height: rect.height,
      id: frame.id, name: frame.name, title: frame.title });
    if (!kind) continue;
    const origin = new URL(frame.getAttribute("src"), doc.baseURI).origin;
    const score = (kind === "ats" ? 1e9 : 0) + rect.width * rect.height;
    best.set(origin, Math.max(best.get(origin) ?? 0, score));
  }
  return [...best.entries()].sort((a, b) => b[1] - a[1]).map(([origin]) => origin);
}
