import type { components } from "@/types/api";

type S = components["schemas"];
export type DocumentOut = S["DocumentOut"];
export type DocumentDetail = S["DocumentDetailOut"];
export type PageOut = S["PageOut"];
export type FolderOut = S["FolderOut"];
export type WorkspaceOut = S["WorkspaceOut"];
export type JobOut = S["JobOut"];
export type UploadPlan = S["UploadPlanOut"];
export type DocumentStatus = DocumentOut["status"];
export type Permission = DocumentDetail["my_permission"];
export type SortKey =
  "-updated_at" | "updated_at" | "-created_at" | "created_at" | "name" | "-name";

export const PROCESSING_STATUSES: readonly DocumentStatus[] = [
  "uploading",
  "scanning",
  "processing",
];
