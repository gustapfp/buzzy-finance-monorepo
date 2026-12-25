import type { ComparableAccount, ComparedBank, FreshOutcome, SettleAnswer, StoredBank } from "./types";

export const comparableAccounts = (accounts: ComparableAccount[]) =>
  accounts.filter(({ kind, number }) => kind !== "unknown" && number !== null && number !== "");

const isCard = ({ kind }: ComparableAccount) => kind === "credit_card";

// A card's number is only its last four digits, so two banks that both have a bank account are never the same by a card.
export const isSameBank = (one: ComparableAccount[], other: ComparableAccount[]): boolean => {
  const [mine, theirs] = [comparableAccounts(one), comparableAccounts(other)];
  const cardsDecide = [mine, theirs].some((accounts) => accounts.every(isCard));
  return mine.some(
    (account) =>
      (cardsDecide || !isCard(account)) &&
      theirs.some(({ kind, number }) => kind === account.kind && number === account.number),
  );
};

export const isStoredHealthy = (bank: StoredBank) => bank.removed_at === null && bank.attention_reason === null;

const standingOf = (bank: StoredBank, fresh: FreshOutcome | undefined): "alive" | "unread" | "gone" => {
  if (bank.removed_at !== null) {
    return "gone";
  }
  const outcome = fresh ?? (isStoredHealthy(bank) ? "no_answer" : "person_must_act");
  if (outcome === "no_answer") {
    return "unread";
  }
  return outcome === "person_must_act" ? "gone" : "alive";
};

// A bank that a reader may have written for never gives its row away: its history would go with it.
const mayHoldHistory = (bank: StoredBank) => bank.accounts.length > 0 || bank.accounts_checked_at !== null;

// `matches` are the banks that are the same bank as `bank`, the one added last first.
export const settle = (
  bank: StoredBank,
  matches: StoredBank[],
  comparedWith: ComparedBank[],
): { answer: Exclude<SettleAnswer, "replaced"> } | { answer: "replaced"; older: StoredBank } => {
  const fresh = new Map(comparedWith.map(({ itemId, outcome }) => [itemId, outcome]));
  const standings = matches.map((match) => standingOf(match, fresh.get(match.id)));
  if (standings.includes("alive")) {
    return { answer: "repeated" };
  }
  if (standings.includes("unread")) {
    return { answer: "unreadable" };
  }
  const older = matches.find(({ removed_at }) => removed_at === null) ?? matches[0];
  return older && !mayHoldHistory(bank) ? { answer: "replaced", older } : { answer: "kept" };
};
