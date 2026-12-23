import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";
import prettier from "eslint-config-prettier";
import { glitchRules } from "./tools/eslint/glitch.mjs";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  prettier,
  {
    rules: {
      "@typescript-eslint/no-explicit-any": "error",
      "@typescript-eslint/no-non-null-assertion": "error",
    },
  },
  ...glitchRules,
  globalIgnores([".next/**", "out/**", "build/**", "next-env.d.ts", ".claude/**", "docs/**"]),
]);

export default eslintConfig;
