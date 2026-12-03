// Message names exchanged between popup, background and content script.
export const MSG = {
  DEV_PING: "DEV_PING",         // background -> options page (development trigger): is it alive?
  FILL_PAGE: "FILL_PAGE",       // popup -> background (-> content script)
  CLEAR_MARKS: "CLEAR_MARKS",   // popup -> background (-> content script)
  GET_JOB_REGION: "GET_JOB_REGION", // popup -> background: zone of the job remembered for this site
  SET_JOB_REGION: "SET_JOB_REGION", // popup -> background: zone chosen by hand ("" = automatic)
  SAVE_FIXTURE: "SAVE_FIXTURE", // popup -> background (-> content script), downloads a sanitized snapshot
  MEMORY_LEARN: "MEMORY_LEARN", // content script -> background: answers to remember (shared/memory.js)
  LEARN_PAGE: "LEARN_PAGE",
  LLM_ANSWER: "LLM_ANSWER",
  NEXT_FIELD: "NEXT_FIELD",
  CHECK_ELIGIBILITY: "CHECK_ELIGIBILITY", // popup -> background (-> content script): can I apply here (visa)?
  PROFILE_FROM_CV: "PROFILE_FROM_CV",
  // Candidat panel on the page (src/bridge/bridge.js) -> background, driven by Claude in Chrome or the user.
  BRIDGE_FILL: "BRIDGE_FILL",         // fill the form of this tab, answer with the plain-text report
  BRIDGE_ACK: "BRIDGE_ACK",           // the fields "À vérifier" were checked
  BRIDGE_NEXT: "BRIDGE_NEXT",         // guarded next step (content/next-step.js)
  BRIDGE_DOCUMENT: "BRIDGE_DOCUMENT", // this application's CV or cover letter, for this tab only
  BRIDGE_STATE: "BRIDGE_STATE",       // files given for this tab and last report (panel shown again)
  BRIDGE_SYNC: "BRIDGE_SYNC",         // options -> background: register or remove the panel script // options -> background: profile values read from the stored CV     // popup -> background (-> content script): scroll to the next field to complete     // content script -> background: answer the questions left (background/llm.js)     // popup -> background (-> content script): remember every answer of the page
};
