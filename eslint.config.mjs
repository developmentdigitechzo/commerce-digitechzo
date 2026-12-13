import next from "eslint-config-next";

const config = [
  ...next,
  { ignores: [".claude/**", "screenshots*/**", ".next/**", "node_modules/**", "drizzle/**", ".data/**", "test-results/**", "playwright-report/**", "next-env.d.ts"] },
];

export default config;
