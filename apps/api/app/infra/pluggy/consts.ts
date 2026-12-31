import type { AccountKind } from "./types";

export const PLUGGY_URL = "https://api.pluggy.ai";
export const ANSWER_LIMIT_MS = 30_000;
export const LONGEST_WAIT_SECONDS = 60;

export const ACCOUNT_KINDS: ReadonlyMap<unknown, AccountKind> = new Map([
  ["CHECKING_ACCOUNT", "checking"],
  ["SAVINGS_ACCOUNT", "savings"],
  ["CREDIT_CARD", "credit_card"],
]);

export const PLUGGY_CODE = /^[A-Z0-9_]{1,64}$/;
// An unknown status can come in any spelling. Lowercase passes only without digits, so no id or secret does.
export const UNKNOWN_STATUS = /^([A-Z0-9_]{1,64}|[A-Za-z_ -]{1,64})$/;
export const DATE_TIME = /^(\d{4})-(\d{2})-(\d{2})T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})$/i;

export const STATUSES_THAT_NEED_THE_PERSON = ["LOGIN_ERROR", "WAITING_USER_INPUT", "WAITING_USER_ACTION"];
export const OUTDATED_CODES_THAT_NEED_THE_PERSON = ["USER_AUTHORIZATION_PENDING", "ACCOUNT_NEEDS_ACTION"];
