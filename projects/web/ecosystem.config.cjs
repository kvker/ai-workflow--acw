const path = require("node:path");
const { readEnvFile, resolveLogDirectory } = require("../../scripts/load-env.cjs");

const fileEnv = readEnvFile(path.resolve(__dirname, "../../.env"));
const logDirectory = resolveLogDirectory(process.env, fileEnv);

module.exports = {
  apps: [
    {
      name: "ai-efficiency-web",
      script: "node_modules/vite/bin/vite.js",
      args: "preview",
      cwd: __dirname,
      exec_mode: "fork",
      autorestart: true,
      watch: false,
      out_file: path.join(logDirectory, "web.log"),
      error_file: path.join(logDirectory, "web-error.log"),
      env: {
        NODE_ENV: "production",
      },
    },
  ],
};
