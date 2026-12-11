import { useId, type InputHTMLAttributes } from "react";
import type { FieldError as RhfFieldError, UseFormRegisterReturn } from "react-hook-form";

import { FieldError, Input, Label } from "@/components/ui/input";

export function Field({
  label,
  registration,
  error,
  ...props
}: {
  label: string;
  registration: UseFormRegisterReturn;
  error?: RhfFieldError | undefined;
} & Omit<InputHTMLAttributes<HTMLInputElement>, "name">) {
  const id = useId();
  const errorId = `${id}-error`;
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      <Input
        id={id}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? errorId : undefined}
        {...registration}
        {...props}
      />
      <FieldError id={errorId} message={error?.message} />
    </div>
  );
}
