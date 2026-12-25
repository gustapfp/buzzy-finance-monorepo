import { readFileSync } from "node:fs";
import path from "node:path";

const API_ROOT = path.resolve(__dirname, "../../../../..");
const REPO_ROOT = path.resolve(API_ROOT, "../..");
const FAKES = "app/tests/fakes";

const read = (file: string) => readFileSync(file, "utf8");

describe("test-only Google token fake", () => {
  test("only the start:e2e, test and watch scripts load it", () => {
    const { scripts } = JSON.parse(read(path.join(API_ROOT, "package.json"))) as { scripts: Record<string, string> };
    const loading = Object.entries(scripts)
      .filter(([, command]) => command.includes(FAKES))
      .map(([name]) => name)
      .sort();

    expect(loading).toEqual(["start:e2e", "test", "watch"]);
  });

  test("the production image and stack never name it", () => {
    for (const file of [path.join(API_ROOT, "Dockerfile"), path.join(REPO_ROOT, "infra/prod/compose.yaml")]) {
      expect(read(file)).not.toContain(FAKES);
      expect(read(file)).not.toContain("googleTokenEndpoint");
    }
  });
});
