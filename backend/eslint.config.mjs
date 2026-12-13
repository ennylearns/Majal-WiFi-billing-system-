import { createRequire } from "module";
import js from "@eslint/js";
import tseslint from "typescript-eslint";

const require = createRequire(import.meta.url);
const noProseComments = require("../eslint-rules/no-prose-comments.js");

export default tseslint.config(
  { ignores: ["dist/**", "node_modules/**"] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    plugins: {
      local: {
        rules: {
          "no-prose-comments": noProseComments,
        },
      },
    },
    rules: {
      "local/no-prose-comments": "error",
      "@typescript-eslint/no-explicit-any": "off",
      "@typescript-eslint/no-unused-vars": [
        "warn",
        {
          argsIgnorePattern: "^_",
          varsIgnorePattern: "^_",
          caughtErrorsIgnorePattern: "^_",
        },
      ],
      "no-empty": ["error", { allowEmptyCatch: true }],
      "preserve-caught-error": "off",
    },
  }
);
