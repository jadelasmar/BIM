// The seasonal snow: on from 1 December to 6 January, unless this browser
// turned it off.
const STORAGE_KEY = "bim-nexus-snow";
export const SNOW_CHANGE_EVENT = "bim-nexus-snow-change";

export function isSnowSeason(date = new Date()) {
  return date.getMonth() === 11 || (date.getMonth() === 0 && date.getDate() <= 6);
}

export function snowEnabled() {
  try {
    return window.localStorage.getItem(STORAGE_KEY) !== "off";
  } catch {
    return true;
  }
}

export function setSnowEnabled(enabled) {
  try {
    window.localStorage.setItem(STORAGE_KEY, enabled ? "on" : "off");
  } catch {
    // Private browsing: the choice lasts for this page only.
  }
  document.dispatchEvent(new CustomEvent(SNOW_CHANGE_EVENT, { detail: enabled }));
}
