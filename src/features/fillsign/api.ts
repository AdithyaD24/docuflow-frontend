/**
 * Fill & sign (backend Phase 8): AcroForm fields + saved values, and saved signatures.
 * Placing a signature is an annotation of type `signature` (see AnnotationLayer).
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { api, unwrap } from "@/lib/api";
import type { components } from "@/types/api";

type S = components["schemas"];
export type FieldValue = string | boolean | null;
export type NewSignature = S["SignatureCreate"];

const fetchForm = (documentId: string) =>
  unwrap(
    api.GET("/api/v1/documents/{document_id}/form", {
      params: { path: { document_id: documentId } },
    }),
  );
const fetchSignatures = () => unwrap(api.GET("/api/v1/signatures"));

// Response shapes as the client sees them (JSON arrays, not tuples).
export type FormData = Awaited<ReturnType<typeof fetchForm>>;
export type FormField = FormData["fields"][number];
export type SavedSignature = Awaited<ReturnType<typeof fetchSignatures>>[number];

export const fillSignKeys = {
  form: (documentId: string) => ["form", documentId] as const,
  signatures: ["signatures"] as const,
};

export function useForm(documentId: string, enabled = true) {
  return useQuery({
    queryKey: fillSignKeys.form(documentId),
    enabled,
    staleTime: 30_000,
    queryFn: () => fetchForm(documentId),
  });
}

/** Saves values (merged by name). Optimistic: the cache shows the new values at once. */
export function useSaveForm(documentId: string) {
  const qc = useQueryClient();
  const key = fillSignKeys.form(documentId);
  return useMutation({
    mutationFn: (values: Record<string, FieldValue>) =>
      unwrap(
        api.PUT("/api/v1/documents/{document_id}/form", {
          params: { path: { document_id: documentId } },
          body: { values },
        }),
      ),
    onMutate: async (values) => {
      await qc.cancelQueries({ queryKey: key });
      const before = qc.getQueryData<FormData>(key);
      if (before) qc.setQueryData<FormData>(key, mergeValues(before, values));
      return { before };
    },
    onError: (_e, _v, ctx) => {
      if (ctx?.before) qc.setQueryData(key, ctx.before);
    },
    onSuccess: (data) => qc.setQueryData(key, data),
  });
}

export function mergeValues(form: FormData, values: Record<string, FieldValue>): FormData {
  return { ...form, values: { ...form.values, ...values } };
}

/** The value a field shows: the saved one, else what the file itself holds. */
export function valueOf(form: FormData, field: FormField): FieldValue {
  return field.name in form.values
    ? (form.values[field.name] ?? null)
    : (field.default_value ?? null);
}

export function useSignatures(enabled = true) {
  return useQuery({
    queryKey: fillSignKeys.signatures,
    enabled,
    queryFn: fetchSignatures,
  });
}

export function useSignatureMutations() {
  const qc = useQueryClient();
  const refresh = () => qc.invalidateQueries({ queryKey: fillSignKeys.signatures });
  return {
    create: useMutation({
      mutationFn: (body: NewSignature) => unwrap(api.POST("/api/v1/signatures", { body })),
      onSuccess: refresh,
    }),
    remove: useMutation({
      mutationFn: (id: string) =>
        unwrap(
          api.DELETE("/api/v1/signatures/{signature_id}", {
            params: { path: { signature_id: id } },
          }),
        ),
      onSuccess: refresh,
    }),
  };
}
