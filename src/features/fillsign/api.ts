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
interface SaveRequest {
  values: Record<string, FieldValue>;
  before: FormData | undefined;
}

/**
 * Saves field values optimistically. The cache is updated synchronously, before the mutation
 * starts: controlled inputs (checkboxes) re-render with React's own event handling, and an
 * update applied a tick later (after `await cancelQueries`) would first snap them back.
 */
export function useSaveForm(documentId: string) {
  const qc = useQueryClient();
  const key = fillSignKeys.form(documentId);
  const mutationKey = ["form-save", documentId];
  const mutation = useMutation({
    mutationKey,
    mutationFn: ({ values }: SaveRequest) =>
      unwrap(
        api.PUT("/api/v1/documents/{document_id}/form", {
          params: { path: { document_id: documentId } },
          body: { values },
        }),
      ),
    onError: (_e, { before }) => {
      if (before) qc.setQueryData(key, before);
    },
    // Saves overlap (text on Enter, then a checkbox): an earlier response must not overwrite a
    // later optimistic edit, so only the last save in flight takes the server's snapshot.
    onSuccess: (data) => {
      if (qc.isMutating({ mutationKey }) <= 1) qc.setQueryData(key, data);
    },
  });
  const save = (values: Record<string, FieldValue>, options?: { onError?: (e: Error) => void }) => {
    const before = qc.getQueryData<FormData>(key);
    // No revert: a refetch in flight must not restore the pre-edit snapshot over this change.
    void qc.cancelQueries({ queryKey: key }, { revert: false });
    if (before) qc.setQueryData<FormData>(key, mergeValues(before, values));
    mutation.mutate({ values, before }, options);
  };
  return { save, isPending: mutation.isPending };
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
