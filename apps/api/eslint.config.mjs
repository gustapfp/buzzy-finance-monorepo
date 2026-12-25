// @ts-check

import js from "@eslint/js";
import { defineConfig, globalIgnores } from "eslint/config";
import tseslint from "typescript-eslint";
import eslintConfigPrettier from "eslint-config-prettier/flat";

// A fixed value: a literal, or an array, object, Set or Map of them. An object of functions is a module, not a constant.
const FIXED_VALUE =
  ":matches([init.type=/^(Literal|TemplateLiteral|UnaryExpression|BinaryExpression|ArrayExpression|TSAsExpression|TSSatisfiesExpression)$/], [init.type='ObjectExpression']:not(:has(Property[shorthand=true], ArrowFunctionExpression, FunctionExpression)), [init.type='NewExpression'][init.callee.name=/^(Set|Map|RegExp)$/])";
const UPPERCASE_CONSTANT = `VariableDeclaration[kind='const'] > VariableDeclarator[id.name=/^[A-Z][A-Z0-9_]+$/]${FIXED_VALUE}`;

export default defineConfig([
  globalIgnores(["./dist"]),
  {
    files: ["**/*.{js,ts}"],
    extends: [js.configs.recommended, tseslint.configs.recommended, eslintConfigPrettier],
    rules: {
      "@typescript-eslint/no-explicit-any": "off",
    },
  },
  {
    files: ["app/**/*.ts"],
    ignores: ["app/**/consts.ts", "app/tests/**", "app/infra/migrations/**"],
    rules: {
      "no-restricted-syntax": [
        "error",
        {
          selector: `Program > ${UPPERCASE_CONSTANT}, Program > ExportNamedDeclaration > ${UPPERCASE_CONSTANT}`,
          message: "Constants live in the module's consts.ts.",
        },
      ],
    },
  },
]);
