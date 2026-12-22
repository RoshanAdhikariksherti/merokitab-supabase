import { defineConfig } from "eslint/config";
import expoConfig from "eslint-config-expo/flat.js";

export default defineConfig([
  expoConfig,
  {
    ignores: [
      "dist/*",
      // Generated bundles, vendored web assets and IDE output are not app source.
      ".qodana-*.js",
      ".history-memo/**",
      ".expo/**",
      "android-backup/**",
      "android/**",
      "attached_assets/**",
      "public/**",
      "coverage/**",
      // Deno Edge Functions use npm: specifiers the Node resolver cannot follow.
      "supabase/functions/**",
      // Local virtualenv not used by this project.
      "**/.venv/**",
    ],
  },
  {
    // Node tooling config files are CommonJS and rely on Node globals.
    files: ["*.cjs", "scripts/**/*.cjs"],
    languageOptions: {
      globals: {
        __dirname: "readonly",
        __filename: "readonly",
        require: "readonly",
        module: "writable",
        exports: "writable",
        process: "readonly",
      },
    },
  },
  {
    rules: {
      // This codebase intentionally mirrors props/params/async results into state inside effects
      // (router params -> form state, cached profile -> form drafts). Those writes are guarded and
      // do not loop. Kept as a warning so a genuine cascading-render regression still shows up,
      // while the CI gate stays green for the intentional cases.
      "react-hooks/set-state-in-effect": "warn",
    },
  },
]);
