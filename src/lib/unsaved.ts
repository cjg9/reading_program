/** Tracks an unsaved practice draft so every way out of the studio can ask first. */
let unsaved = false;
export const DISCARD_MESSAGE = "Leave the practice studio? Your unsaved changes to this practice will be lost.";

export function setUnsavedDraft(value: boolean) {
  unsaved = value;
}

export function hasUnsavedDraft() {
  return unsaved;
}

/** True when there is nothing to lose or the teacher agrees to discard the draft. */
export function confirmDiscardDraft() {
  if (!unsaved) return true;
  if (!window.confirm(DISCARD_MESSAGE)) return false;
  unsaved = false;
  return true;
}

// Reloading or closing the tab also warns while a draft is unsaved.
if (typeof window !== "undefined") {
  window.addEventListener("beforeunload", event => {
    if (!unsaved) return;
    event.preventDefault();
    event.returnValue = "";
  });
}
