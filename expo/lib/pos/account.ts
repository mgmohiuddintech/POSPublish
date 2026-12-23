// The rules for changing your own password on the till. The length matches the website's rule for new passwords
// (`src/signup/validation.ts`); change both together.
export const MIN_PASSWORD_LENGTH = 8;

/** Why the typed passwords cannot be saved, or null when they can. */
export function passwordChangeProblem(current: string, next: string, again: string): string | null {
  if (!current) return "Enter your current password.";
  if (!next) return "Enter a new password.";
  if (next.length < MIN_PASSWORD_LENGTH) return `Use at least ${MIN_PASSWORD_LENGTH} characters for the new password.`;
  if (next === current) return "The new password must be different from the current one.";
  if (again !== next) return "The new passwords don't match.";
  return null;
}

/** The user's role as shown on screen: "manager" reads "Manager". */
export function roleLabel(role: string): string {
  const value = role.trim();
  return value ? value.charAt(0).toUpperCase() + value.slice(1).replace(/_/g, " ") : "—";
}
