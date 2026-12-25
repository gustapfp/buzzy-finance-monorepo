// Runs under tsx in a child process with the Pluggy fake preloaded: called from Jest, `authenticateConnection` would
// reach the real Pluggy. Prints its answer for each person, and what the session then reads when it is healthy.
import pluggyConnectionModel from "api/v1/pluggyConnection/model";
import { DB_POOL } from "infra/database/database";
import { pluggyGateway } from "infra/pluggy/pluggyGateway";

const [itemId = "", ...userIds] = process.argv.slice(2);

const answerFor = async (userId: string) => {
  const result = await pluggyConnectionModel.authenticateConnection(userId);
  return result.outcome === "healthy"
    ? { result, item: await pluggyGateway.readItem(result.session, itemId) }
    : { result };
};

const run = async () => {
  const answers = [];
  for (const userId of userIds) {
    answers.push(await answerFor(userId));
  }
  process.stdout.write(JSON.stringify(answers));
  await DB_POOL.end();
};

void run();
