import { dirname } from "path";
import { fileURLToPath } from "url";
import js from "@eslint/js";
import { FlatCompat } from "@eslint/eslintrc";

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const compat = new FlatCompat({
  baseDirectory: __dirname,
  recommendedConfig: js.configs.recommended,
});

const config = [
  // Build output and agent worktrees (full copies of the repo) are not source.
  { ignores: [".next/**", ".claude/**", "coverage/**", "playwright-report/**", "test-results/**"] },
  ...compat.extends("next"),
];

export default config;
