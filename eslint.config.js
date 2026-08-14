import js from "@eslint/js";
import globals from "globals";

export default [
  { ignores: ["dist/**", "archive/**", "node_modules/**"] },
  js.configs.recommended,
  {
    files: ["src/**/*.js"],
    languageOptions: { ecmaVersion: 2022, sourceType: "module", globals: globals.browser },
    rules: {
      "no-console": ["warn", { allow: ["warn", "error"] }],
      "no-unused-vars": ["error", { argsIgnorePattern: "^_" }]
    }
  },
  {
    files: ["server/**/*.js", "api/**/*.js", "netlify/functions/**/*.js", "scripts/**/*.js", "vite.config.js"],
    languageOptions: { ecmaVersion: 2024, sourceType: "module", globals: globals.node },
    rules: { "no-console": "off", "no-unused-vars": ["error", { argsIgnorePattern: "^_" }] }
  }
];