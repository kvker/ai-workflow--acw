const path = require("node:path");
const { readEnvFile, resolveLogDirectory } = require("../../scripts/load-env.cjs");

const fileEnv = readEnvFile(path.resolve(__dirname, "../../.env"));
const logDirectory = resolveLogDirectory(process.env, fileEnv);

module.exports = {
  apps: [
    {
      name: "ai-efficiency-flow-service",
      script: "dist/app.js",
      cwd: __dirname,
      exec_mode: "fork",
      autorestart: true,
      watch: false,
      watch_delay: 500,
      ignore_watch: ["node_modules", "data", "test", "*.log"],
      out_file: path.join(logDirectory, "flow-service.log"),
      error_file: path.join(logDirectory, "flow-service-error.log"),
      env: {
        NODE_ENV: "production",
      },
    },
  ],
};
