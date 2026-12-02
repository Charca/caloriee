import { defineConfig } from "vitest/config";
export default defineConfig({
  test: {
    env: {
      DATABASE_URL:
        process.env.TEST_DATABASE_URL ??
        "postgres://caloriee:caloriee@127.0.0.1:55433/caloriee_test",
      AI_API_KEY: "",
    },
    fileParallelism: false,
    testTimeout: 15000,
    hookTimeout: 15000,
  },
});
