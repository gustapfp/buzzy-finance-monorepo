import { execFile } from "node:child_process";
import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);
const API_ROOT = join(__dirname, "..", "..", "..", "..", "..");
const scripts = (
  JSON.parse(readFileSync(join(API_ROOT, "package.json"), "utf8")) as { scripts: Record<string, string> }
).scripts;

const serverEnvFlags = (scriptName: string): string[] => {
  const script = scripts[scriptName] ?? "";
  const match = /tsx (?:watch )?((?:--[\w-]+(?:=| )\S+ )+)app\/api\/server\.ts/.exec(script);
  if (!match?.[1]) {
    throw new Error(`no tsx command starting app/api/server.ts in the "${scriptName}" script`);
  }
  return match[1]
    .trim()
    .split(/\s+/)
    .filter((flag) => flag.startsWith("--env-file"));
};

let workDir: string;

beforeEach(() => {
  workDir = mkdtempSync(join(tmpdir(), "buzzy-env-"));
  copyFileSync(join(API_ROOT, ".env.development"), join(workDir, ".env.development"));
});

afterEach(() => {
  rmSync(workDir, { recursive: true, force: true });
});

const readClientId = async (scriptName: string, shellEnv: Record<string, string> = {}) => {
  const { stdout } = await execFileAsync(
    process.execPath,
    [...serverEnvFlags(scriptName), "-e", "process.stdout.write(process.env.GOOGLE_CLIENT_ID ?? '')"],
    { cwd: workDir, env: { PATH: process.env.PATH ?? "", ...shellEnv } },
  );
  return stdout;
};

const writeLocalFile = () => {
  writeFileSync(join(workDir, ".env.development.local"), "GOOGLE_CLIENT_ID=from-local\n");
};

describe("environment files read by the API scripts", () => {
  test("dev reads .env.development.local over .env.development", async () => {
    writeLocalFile();

    expect(await readClientId("dev")).toBe("from-local");
  });

  test("dev reads the placeholders when .env.development.local is absent", async () => {
    expect(await readClientId("dev")).toBe("placeholder-google-client-id");
  });

  test("a shell export wins over both files in dev", async () => {
    writeLocalFile();

    expect(await readClientId("dev", { GOOGLE_CLIENT_ID: "from-shell" })).toBe("from-shell");
  });

  test("start:e2e, test and watch ignore .env.development.local", async () => {
    writeLocalFile();

    expect(await readClientId("start:e2e")).toBe("placeholder-google-client-id");
    expect(await readClientId("test")).toBe("placeholder-google-client-id");
    expect(await readClientId("watch")).toBe("placeholder-google-client-id");
  });
});
