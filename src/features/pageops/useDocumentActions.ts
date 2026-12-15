import { toast } from "sonner";

import { errorMessage } from "@/lib/problem";

import type { DocumentDetail } from "../documents/types";
import { saveExport, start, useJobRunner, versionOf } from "./api";

/** Export (native, flattened or password protected), redact and compress, as jobs with toasts. */
export function useDocumentActions(doc: DocumentDetail) {
  const run = useJobRunner();
  return {
    exportPdf: async (flatten: boolean) => {
      const job = await run(() => start.export(doc.id, flatten), {
        label: flatten ? "Flattening annotations" : "Exporting with annotations",
        success: "Your download is starting",
        documentId: doc.id,
      });
      if (job) await saveExport(job.id).catch((e: unknown) => toast.error(errorMessage(e)));
    },
    exportProtected: async (password: string) => {
      const job = await run(() => start.export(doc.id, false, password), {
        label: "Encrypting a protected copy",
        success: "Your protected PDF is downloading",
        documentId: doc.id,
      });
      if (job) await saveExport(job.id).catch((e: unknown) => toast.error(errorMessage(e)));
    },
    redact: (purgeHistory: boolean) =>
      run(() => start.redact(doc.id, purgeHistory), {
        label: "Applying redactions",
        success: (j) => `Redacted into version ${versionOf(j)}`,
        documentId: doc.id,
      }),
    makeSearchable: () =>
      run(() => start.ocr(doc.id), {
        label: "Recognizing text",
        success: (j) => `Searchable now (version ${versionOf(j)})`,
        documentId: doc.id,
      }),
    compress: () =>
      run(() => start.compress(doc.id), {
        label: "Compressing",
        success: (j) => `Compressed into version ${versionOf(j)}`,
        documentId: doc.id,
      }),
  };
}
