

// Give the success toast its full 1s display window before a full-page
// navigation unmounts it -- otherwise it's shown and torn down early.
export const SUCCESS_NAVIGATE_DELAY_MS = 1000;

export function navigateAfterDelay(path) {
  setTimeout(() => window.location.assign(path), SUCCESS_NAVIGATE_DELAY_MS);
}
