/**
 * Typed views of AI job results (`job.result` is free-form JSON in the API schema). Each
 * reader checks the shape at runtime and drops anything malformed instead of crashing.
 */

type Json = Record<string, unknown>;

const isObject = (v: unknown): v is Json => typeof v === "object" && v !== null;
const str = (v: unknown): string | null => (typeof v === "string" ? v : null);
const int = (v: unknown): number | null =>
  typeof v === "number" && Number.isInteger(v) ? v : null;

export interface Summary {
  text: string;
  truncated: boolean;
  pagesCovered: number | null;
}

export function summaryOf(result: unknown): Summary | null {
  if (!isObject(result) || result.kind !== "summary") return null;
  const text = str(result.summary);
  if (text === null) return null;
  return { text, truncated: result.truncated === true, pagesCovered: int(result.pages_covered) };
}

export interface ExtractedField {
  field: string;
  value: string | null;
  page: number | null;
  quote: string | null;
}

export function fieldsOf(result: unknown): ExtractedField[] {
  if (!isObject(result) || !Array.isArray(result.fields)) return [];
  return result.fields.flatMap((f: unknown) => {
    if (!isObject(f)) return [];
    const field = str(f.field);
    return field === null
      ? []
      : [{ field, value: str(f.value), page: int(f.page), quote: str(f.quote) }];
  });
}

export type Rect = [number, number, number, number];

export interface Suggestion {
  pageIndex: number;
  text: string;
  category: string;
  reason: string;
  rects: Rect[];
}

function rect(v: unknown): Rect | null {
  if (!Array.isArray(v) || v.length !== 4) return null;
  const nums = v.filter((n): n is number => typeof n === "number" && Number.isFinite(n));
  return nums.length === 4 ? [nums[0] ?? 0, nums[1] ?? 0, nums[2] ?? 0, nums[3] ?? 0] : null;
}

export function suggestionsOf(result: unknown): Suggestion[] {
  if (!isObject(result) || !Array.isArray(result.suggestions)) return [];
  return result.suggestions.flatMap((s: unknown) => {
    if (!isObject(s)) return [];
    const pageIndex = int(s.page_index);
    const text = str(s.text);
    const rects = Array.isArray(s.rects) ? s.rects.map(rect).filter((r) => r !== null) : [];
    if (pageIndex === null || text === null || rects.length === 0) return [];
    return [
      {
        pageIndex,
        text,
        category: str(s.category) ?? "other",
        reason: str(s.reason) ?? "",
        rects,
      },
    ];
  });
}

export const CATEGORY_LABELS: Record<string, string> = {
  name: "Name",
  email: "Email",
  phone: "Phone",
  address: "Address",
  date_of_birth: "Date of birth",
  id_number: "ID number",
  financial: "Financial",
  health: "Health",
  other: "Other",
};
