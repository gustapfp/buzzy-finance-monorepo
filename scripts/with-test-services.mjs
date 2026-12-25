// Runs a command with its own Postgres and MailCatcher, and removes them when it ends, pass or fail.
// Every port is a free one, so a run needs nothing stopped and never touches the dev database.
//   node scripts/with-test-services.mjs <command> [args...]
import { execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:net";
import { constants } from "node:os";
import { fileURLToPath } from "node:url";

const COMPOSE_FILE = fileURLToPath(new URL("../apps/api/app/infra/docker/docker-compose.test.yml", import.meta.url));
const compose = (args, stdio = "inherit") =>
  execFileSync("docker", ["compose", "-p", `buzzy-finance-test-${process.pid}`, "-f", COMPOSE_FILE, ...args], {
    encoding: "utf8",
    stdio,
  });

const servicePort = (service, port) =>
  compose(["port", service, String(port)], ["ignore", "pipe", "inherit"])
    .trim()
    .split(":")
    .at(-1);

const freePorts = async (count) => {
  const servers = Array.from({ length: count }, () => createServer().listen(0));
  await Promise.all(servers.map((server) => once(server, "listening")));
  const ports = servers.map((server) => server.address().port);
  await Promise.all(servers.map((server) => new Promise((resolve) => server.close(resolve))));
  return ports;
};

const [command, ...args] = process.argv.slice(2);
if (!command) {
  console.error("usage: node scripts/with-test-services.mjs <command> [args...]");
  process.exit(64);
}

// A signal ends the command; this process stays alive to remove the services.
let child;
let stopped;
for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"]) {
  process.on(signal, () => {
    stopped = signal;
    child?.kill(signal);
  });
}

const run = async () => {
  compose(["up", "-d", "--wait", "--quiet-pull"]);
  const postgresPort = servicePort("postgresql", 5432);
  const [apiPort, webPort] = await freePorts(2);
  if (stopped) return;

  child = spawn(command, args, {
    stdio: "inherit",
    env: {
      ...process.env,
      POSTGRES_HOST: "localhost",
      POSTGRES_PORT: postgresPort,
      DATABASE_URL: `postgres://buzzy:buzzyfinance@localhost:${postgresPort}/localhost_db`,
      SMTP_HOST: "localhost",
      SMTP_PORT: servicePort("mailcatcher", 1025),
      EMAIL_HTTP_HOST: "localhost",
      EMAIL_HTTP_PORT: servicePort("mailcatcher", 1080),
      PORT: String(apiPort),
      BASE_URL: `http://localhost:${apiPort}`,
      WEBAPP_URL: `http://localhost:${webPort}`,
    },
  });
  const [code, signal] = await once(child, "exit");
  return code ?? 128 + constants.signals[signal];
};

try {
  process.exitCode = await run();
  // An interrupted run never counts as a pass, whatever the command answered to the signal.
  if (stopped) process.exitCode = 128 + constants.signals[stopped];
} catch (error) {
  console.error(error);
  process.exitCode = 1;
} finally {
  compose(["down", "--volumes", "--timeout", "1"]);
}
