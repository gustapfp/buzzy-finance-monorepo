import type { ClientBase } from "pg";
import { PluggyConnectionChangedError } from "infra/errors/PluggyConnectionErrors";
import { banksOf, retireBanks, storeAccounts, writeBank } from "./bankRows";
import { isSameBank, settle } from "./compareBanks";
import { DELETE_BANK_STATEMENT, LOCK_CONNECTION_OF_BANK_STATEMENT } from "./consts";
import type { AccountsToSettle, SettledAccounts } from "./types";

// Decides, with the accounts just read, whether a bank is one the person already has, and writes the answer with the
// client it is given. `comparedWith` holds the banks its caller has just read: a stored health can be out of date.
export const settleAccounts = async (
  { itemId, accounts, comparedWith }: AccountsToSettle,
  client: ClientBase,
): Promise<SettledAccounts> => {
  const locked = await client.query(LOCK_CONNECTION_OF_BANK_STATEMENT, [itemId]);
  const connectionId: string | undefined = locked.rows[0]?.id;
  const banks = connectionId === undefined ? [] : await banksOf(connectionId, client);
  const bank = banks.find(({ id, removed_at }) => id === itemId && removed_at === null);
  if (connectionId === undefined || !bank) {
    throw new PluggyConnectionChangedError();
  }
  const matches = banks.filter((other) => other.id !== itemId && isSameBank(accounts, other.accounts));
  const decision = settle(bank, matches, comparedWith);

  if (decision.answer === "repeated") {
    await retireBanks([itemId], client);
  }
  if (decision.answer === "kept") {
    await retireBanks(
      matches.map(({ id }) => id),
      client,
    );
    await storeAccounts(itemId, accounts, client);
  }
  if (decision.answer === "replaced") {
    const { id } = decision.older;
    const consentExpiresAt = bank.consent_expires_at?.toISOString() ?? null;
    // Goes first: both rows cannot hold the same item id.
    await client.query(DELETE_BANK_STATEMENT, [itemId]);
    await writeBank(
      { id, connectionId, pluggyItemId: bank.pluggy_item_id, item: { outcome: "healthy", consentExpiresAt } },
      client,
    );
    await storeAccounts(id, accounts, client);
    await retireBanks(
      matches.map((match) => match.id).filter((matchId) => matchId !== id),
      client,
    );
    return { answer: "replaced", id };
  }
  return { answer: decision.answer, id: itemId };
};
