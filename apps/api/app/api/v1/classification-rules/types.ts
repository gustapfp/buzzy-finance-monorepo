import type { Request, Response } from "express";
import type { RecordIdParams } from "../categories/types";

export interface ClassificationRule {
  id: string;
  user_id: string;
  text: string;
  text_key: string;
  category_id: string;
  tag_id: string | null;
  created_at: Date;
  updated_at: Date;
}

export interface RuleMatch {
  category_id: string;
  tag_id: string | null;
}

// ------ SCHEMAS ------
export interface RuleResponseBody {
  id: string;
  text: string;
  category_id: string;
  tag_id: string | null;
  created_at: string;
  updated_at: string;
}

// --- GET ---
export type RuleListResponse = Response<RuleResponseBody[]>;

// --- POST and PATCH ---
export interface RuleRequestBody {
  text?: unknown;
  category_id?: unknown;
  tag_id?: unknown;
}
export type RuleCreateRequest = Request<Record<string, never>, unknown, RuleRequestBody | undefined>;
export type RuleUpdateRequest = Request<RecordIdParams, unknown, RuleRequestBody | undefined>;
export type RuleResponse = Response<RuleResponseBody>;
