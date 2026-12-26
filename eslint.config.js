import tseslint from "typescript-eslint";

export default [
  ...tseslint.configs.recommended,
  { files: ["**/*.mjs"], rules: { "no-undef": "off" } },
];
