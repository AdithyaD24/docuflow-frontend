import { toast } from "sonner";

import { errorMessage } from "@/lib/problem";

import type { DocumentDetail } from "../documents/types";
import { saveExport, start, useJobRunner, versionOf } from "./api";

/** Export with annotations (native or flattened) and compress, as jobs with toasts. */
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
    compress: () =>
      run(() => start.compress(doc.id), {
        label: "Compressing",
        success: (j) => `Compressed into version ${versionOf(j)}`,
        documentId: doc.id,
      }),
  };
}
