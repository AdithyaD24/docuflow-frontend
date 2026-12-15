export const MIN_PASSWORD = 6;
export const MAX_PASSWORD = 128;

/** Checks the two password fields; returns the problem to show, or null when they are fine. */
export function passwordProblem(password: string, confirm: string): string | null {
  if (password.length < MIN_PASSWORD) return `Use at least ${String(MIN_PASSWORD)} characters.`;
  if (password.length > MAX_PASSWORD) return `Use at most ${String(MAX_PASSWORD)} characters.`;
  if (password !== confirm) return "The passwords don't match.";
  return null;
}
