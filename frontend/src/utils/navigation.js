// Every jump made from code goes through navigate(), so it swaps the page in place like a link does
// (routes/pageNavigation.js registers the navigator). Without one it is a normal page load.
let navigator = (path) => window.location.assign(path);
let pending = null;

export function setNavigator(next) {
  navigator = next;
}

// A delayed jump must not pull the user away from a page they have since chosen.
export function cancelDelayedNavigation() {
  clearTimeout(pending);
}

export function navigate(path) {
  cancelDelayedNavigation();
  navigator(path);
}

// Give the success toast its full 1s display window before moving on.
export const SUCCESS_NAVIGATE_DELAY_MS = 1000;

export function navigateAfterDelay(path) {
  cancelDelayedNavigation();
  pending = setTimeout(() => navigate(path), SUCCESS_NAVIGATE_DELAY_MS);
}
