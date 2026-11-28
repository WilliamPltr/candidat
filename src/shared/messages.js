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
  PROFILE_FROM_CV: "PROFILE_FROM_CV", // options -> background: profile values read from the stored CV     // popup -> background (-> content script): scroll to the next field to complete     // content script -> background: answer the questions left (background/llm.js)     // popup -> background (-> content script): remember every answer of the page
};
