// The backend refuses control characters other than tab, line feed and carriage return.
// eslint-disable-next-line no-control-regex
const CONTROL_CHARACTERS = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/

export type DraftProblem = 'too_long' | 'control_characters' | null

/**
 * What is wrong with a draft, if anything, checked as the backend will (on the trimmed text) against
 * `maxChars`, the backend's limit from capabilities. An empty draft is not a problem: it simply
 * cannot be sent. The backend still has the final word.
 */
export function checkDraft(draft: string, maxChars: number): DraftProblem {
  if (draft.trim().length > maxChars) return 'too_long'
  if (CONTROL_CHARACTERS.test(draft)) return 'control_characters'
  return null
}
