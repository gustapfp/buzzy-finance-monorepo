import type { Request, Response } from "express";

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
