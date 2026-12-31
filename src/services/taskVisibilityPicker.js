/**
 * A tiny hand-off store for the "Select People for Task Visibility"
 * screen. Structurally identical to src/services/locationPicker.js and
 * for the same reason: React Navigation params must be serialisable, so
 * a callback cannot be passed to the picker screen, and goBack() cannot
 * carry new params back to a screen that is still mounted with its own
 * form state. Instead the picker leaves its result here and the screen
 * that opened it collects it when it comes back into focus.
 */

let draft = null;
let result = null;

/** The ids already selected when the picker opens (may be empty). */
export const setVisibilityPickerDraft = userIds => {
  draft = Array.isArray(userIds) ? userIds : [];
};

export const getVisibilityPickerDraft = () => draft || [];

/** Called by the picker once the user saves their selection. */
export const setPickedVisibilityPeople = userIds => {
  result = Array.isArray(userIds) ? userIds : [];
};

/** Called by the screen that opened the picker when it regains focus.
 * Returns null if the picker was never completed (e.g. the user
 * backed out without saving). */
export const takePickedVisibilityPeople = () => {
  const picked = result;
  result = null;
  draft = null;
  return picked;
};
