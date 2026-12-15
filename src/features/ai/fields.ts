/** Same rule as the backend (`ExtractField.field`): a letter, then letters, digits, space, _ or -. */
export const FIELD_NAME = /^[A-Za-z][A-Za-z0-9 _-]{0,63}$/;
export const MAX_FIELDS = 20;

export interface FieldDraft {
  field: string;
  description: string;
}

/** Why the extraction request can't be sent yet, or null when it can. */
export function fieldsProblem(fields: readonly FieldDraft[]): string | null {
  const named = fields.filter((f) => f.field.trim());
  if (!named.length) return "Add at least one field";
  if (named.length > MAX_FIELDS) return `At most ${String(MAX_FIELDS)} fields`;
  const bad = named.find((f) => !FIELD_NAME.test(f.field.trim()));
  if (bad) return `"${bad.field}": use letters, digits, spaces, _ or -`;
  const names = named.map((f) => f.field.trim().toLowerCase());
  if (new Set(names).size !== names.length) return "Field names must be unique";
  return null;
}
