import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { waitForServices } from "infra/scripts/waitForServices";
import { API_ROOT } from "../pluggy/probeClient";
import { ApiProcess } from "./apiProcess";

const NAME = "PLUGGY_ENCRYPTION_KEY";
const REPO_ROOT = join(API_ROOT, "..", "..");
const PROD = join(REPO_ROOT, "infra", "prod");
const keyOf = (bytes: number) => randomBytes(bytes).toString("base64");

const committedKey = () => {
  const line = readFileSync(join(API_ROOT, ".env.development"), "utf8")
    .split("\n")
    .find((text) => text.startsWith(`${NAME}=`));
  return line?.slice(NAME.length + 1) ?? "";
};

describe("the API checks the key before it listens", () => {
  beforeAll(waitForServices);

  test("C19 the API refuses to start with a missing, malformed or committed key", async () => {
    const attempts: Record<string, string | undefined>[] = [
      { [NAME]: undefined },
      { [NAME]: "" },
      { [NAME]: "abc" },
      { [NAME]: keyOf(31) },
      { [NAME]: randomBytes(32).toString("hex") },
      { [NAME]: committedKey(), NODE_ENV: "production", POSTGRES_SSL: "false" },
    ];
    const started = await Promise.all(attempts.map((attempt) => ApiProcess.start(attempt)));
    await Promise.all(started.map((api) => api.stop()));

    for (const [index, { exitCode, output }] of started.entries()) {
      expect(exitCode).toBeGreaterThan(0);
      expect(output).toContain(NAME);
      expect(output).not.toContain("Server running on port");
      const value = attempts[index]?.[NAME];
      if (value) {
        expect(output).not.toContain(value);
      }
    }
  });

  test("C20 the API starts with a well-formed key", async () => {
    const started = await Promise.all([
      ApiProcess.start({ [NAME]: keyOf(32), NODE_ENV: "production", POSTGRES_SSL: "false" }),
      ApiProcess.start({ [NAME]: committedKey() }),
    ]);
    try {
      for (const api of started) {
        expect(api.exitCode).toBeNull();
        expect((await fetch(`${api.origin}/api/v1/status`)).status).toBe(200);
        expect(await api.outputSoFar()).toContain("Server running on port");
      }
    } finally {
      await Promise.all(started.map((api) => api.stop()));
    }
  });
});

describe("infra/prod/deploy.sh checks the key before it changes anything", () => {
  let folder: string;

  beforeEach(() => {
    folder = mkdtempSync(join(tmpdir(), "buzzy-deploy-"));
    copyFileSync(join(PROD, "deploy.sh"), join(folder, "deploy.sh"));
    mkdirSync(join(folder, "bin"));
    writeFileSync(join(folder, "bin", "docker"), `#!/bin/sh\necho "$@" >> "${folder}/docker.log"\n`);
    chmodSync(join(folder, "bin", "docker"), 0o755);
  });

  afterEach(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  const deployWith = (keyLines: string[]) => {
    const env = ["DOMAIN=example.com", "API_IMAGE=api:old", "WEB_IMAGE=web:old", ...keyLines, ""].join("\n");
    writeFileSync(join(folder, ".env"), env);
    const { status, stdout, stderr } = spawnSync("sh", [join(folder, "deploy.sh")], {
      encoding: "utf8",
      env: { PATH: `${join(folder, "bin")}:${process.env.PATH}`, API_IMAGE: "api:new", WEB_IMAGE: "web:new" },
    });
    const log = join(folder, "docker.log");
    return {
      status,
      output: stdout + stderr,
      envBefore: env,
      envAfter: readFileSync(join(folder, ".env"), "utf8"),
      dockerCalls: existsSync(log) ? readFileSync(log, "utf8").split("\n").filter(Boolean) : [],
    };
  };

  const expectStopped = (deployed: ReturnType<typeof deployWith>, value: string) => {
    expect(deployed.status).toBeGreaterThan(0);
    expect(deployed.envAfter).toBe(deployed.envBefore);
    expect(existsSync(join(folder, ".env.next"))).toBe(false);
    expect(deployed.dockerCalls).toEqual([]);
    expect(deployed.output).toContain(NAME);
    if (value) {
      expect(deployed.output).not.toContain(value);
    }
  };

  test("C21 deploy.sh stops on a bad key before it touches .env or docker", () => {
    expectStopped(deployWith([]), "");
    for (const value of ["", "abc", keyOf(31), randomBytes(32).toString("hex")]) {
      expectStopped(deployWith([`${NAME}=${value}`]), value);
    }
    // Compose reads the last line of a repeated variable.
    expectStopped(deployWith([`${NAME}=${keyOf(32)}`, `${NAME}=abc`]), "abc");
  });

  test("C22 deploy.sh goes on with a well-formed key", () => {
    const line = `${NAME}=${keyOf(32)}`;

    const { status, dockerCalls, envAfter } = deployWith([line]);

    expect(status).toBe(0);
    expect(dockerCalls.some((call) => call.startsWith("compose up"))).toBe(true);
    const lines = envAfter.split("\n").filter(Boolean);
    expect(lines).toEqual(["DOMAIN=example.com", line, "API_IMAGE=api:new", "WEB_IMAGE=web:new"]);
  });

  test("C127 deploy.sh refuses the committed development key", () => {
    const value = committedKey();
    expect(value).not.toBe("");

    expectStopped(deployWith([`${NAME}=${value}`]), value);
  });
});

test("C23 the key is declared in every place that configures it", () => {
  const read = (...path: string[]) => readFileSync(join(...path), "utf8");
  const compose = read(PROD, "compose.yaml");
  const api = compose.slice(compose.indexOf("\n  api:\n"), compose.indexOf("\n  postgres:\n"));
  const manual = read(REPO_ROOT, "CLAUDE.md");
  const environment = manual.slice(manual.indexOf("\n## Environment\n"), manual.indexOf("\n## Deploy\n"));

  expect(api).toContain(`${NAME}: \${${NAME}:?`);
  expect(read(PROD, ".env.example").split("\n")).toContain(`${NAME}=`);
  expect(environment).toContain(`\`${NAME}\``);
  const key = Buffer.from(committedKey(), "base64");
  expect(key).toHaveLength(32);
  expect(key.toString("base64")).toBe(committedKey());
});
