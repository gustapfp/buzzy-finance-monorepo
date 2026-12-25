import type { Request, Response } from "express";
import type { BaseError } from "infra/errors/BaseError";
import type { QueryResult } from "pg";

export type CategoryKind = "expense" | "income" | "transfer";

export interface StartingCategory {
  kind: CategoryKind;
  key: string;
  name: string;
}

export interface Category {
  id: string;
  user_id: string;
  origin_key: string | null;
  name: string;
  name_key: string;
  kind: CategoryKind;
  archived_at: Date | null;
  created_at: Date;
  updated_at: Date;
}

export interface Tag {
  id: string;
  category_id: string;
  name: string;
  name_key: string;
  archived_at: Date | null;
  created_at: Date;
  updated_at: Date;
}

export interface NameHolder {
  archived_at: Date | null;
}

export interface NameClaim {
  holderStatement: string;
  holderValues: unknown[];
  taken: (cause: unknown, holder: NameHolder | undefined) => BaseError;
  write: () => Promise<QueryResult>;
}

export interface NamedRecord {
  name: string;
  archived_at: Date | null;
}

export interface NamedRecordUpdate {
  name: string;
  isRenamed: boolean;
  isRestored: boolean;
  invalidFields: string[];
}

export interface OriginCategory {
  category_id: string;
}

// ------ SCHEMAS ------
export interface TagResponseBody {
  id: string;
  category_id: string;
  name: string;
  archived_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface CategoryResponseBody {
  id: string;
  name: string;
  kind: CategoryKind;
  archived_at: string | null;
  created_at: string;
  updated_at: string;
  tags: TagResponseBody[];
}

// --- GET ---
export type CategoryListRequest = Request<Record<string, never>, unknown, unknown, { archived?: string }>;
export type CategoryListResponse = Response<CategoryResponseBody[]>;

// --- POST ---
export interface CategoryCreateRequestBody {
  name?: unknown;
  kind?: unknown;
}
export type CategoryCreateRequest = Request<Record<string, never>, unknown, CategoryCreateRequestBody | undefined>;
export type CategoryResponse = Response<CategoryResponseBody>;

// --- PATCH and DELETE ---
export type RecordIdParams = {
  id: string;
};
export interface NamedRecordUpdateRequestBody {
  name?: unknown;
  archived?: unknown;
}
export interface CategoryUpdateRequestBody extends NamedRecordUpdateRequestBody {
  kind?: unknown;
}
export type CategoryUpdateRequest = Request<RecordIdParams, unknown, CategoryUpdateRequestBody | undefined>;
export type RecordDeleteRequest = Request<RecordIdParams>;

// --- Etiquetas ---
export interface TagCreateRequestBody {
  name?: unknown;
}
export type TagCreateRequest = Request<RecordIdParams, unknown, TagCreateRequestBody | undefined>;
export interface TagUpdateRequestBody extends NamedRecordUpdateRequestBody {
  category_id?: unknown;
}
export type TagUpdateRequest = Request<RecordIdParams, unknown, TagUpdateRequestBody | undefined>;
export type TagResponse = Response<TagResponseBody>;
