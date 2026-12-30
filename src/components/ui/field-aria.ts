/** aria-invalid and aria-describedby for a control whose FormField may show an error. */
export function fieldAria(id: string, error: string | undefined, hint = false) {
  return {
    'aria-invalid': error ? true : undefined,
    'aria-describedby': error ? `${id}-error` : hint ? `${id}-hint` : undefined,
  }
}
