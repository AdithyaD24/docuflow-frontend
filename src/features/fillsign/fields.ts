import type { Rect } from "@/lib/pdfCoords";

import type { FormField } from "./api";

/** "full_name" / "fullName" → "Full name": an accessible name for an input. */
export function fieldLabel(name: string): string {
  const words = name
    .replace(/[_.-]+/g, " ")
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
  return words ? `${words.charAt(0).toUpperCase()}${words.slice(1)}` : "Form field";
}

export function fieldRect(field: FormField): Rect {
  const [x0 = 0, y0 = 0, x1 = 0, y1 = 0] = field.rect;
  return [x0, y0, x1, y1];
}
