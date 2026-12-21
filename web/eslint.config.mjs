import core from "eslint-config-next/core-web-vitals";
import typescript from "eslint-config-next/typescript";
export default [
  ...core,
  ...typescript,
  { ignores: [".next/**", "next-env.d.ts", "test-results/**"] },
];
