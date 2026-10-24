// Message names exchanged between popup, background and content script.
export const MSG = {
  FILL_PAGE: "FILL_PAGE",       // popup -> background (-> content script)
  CLEAR_MARKS: "CLEAR_MARKS",   // popup -> background (-> content script)
  GET_JOB_REGION: "GET_JOB_REGION", // popup -> background: zone of the job remembered for this site
  SET_JOB_REGION: "SET_JOB_REGION", // popup -> background: zone chosen by hand ("" = automatic)
  SAVE_FIXTURE: "SAVE_FIXTURE", // popup -> background (-> content script), downloads a sanitized snapshot
};
