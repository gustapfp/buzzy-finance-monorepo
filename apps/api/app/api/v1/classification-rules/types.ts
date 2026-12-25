import type { Response } from "express";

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
