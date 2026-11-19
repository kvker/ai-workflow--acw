const path = require("node:path");
const { readEnvFile, resolveLogDirectory } = require("../../scripts/load-env.cjs");

const fileEnv = readEnvFile(path.resolve(__dirname, "../../.env"));

const logDirectory = resolveLogDirectory(process.env, fileEnv);

module.exports = {
  apps: [
    {
      name: "ai-efficiency-service",
      script: "dist/app.js",
      cwd: __dirname,
      exec_mode: "fork", // fork 且不显式声明 instances 时 out_file/error_file 为固定文件名；cluster 或显式 instances 会追加实例 id 后缀
      autorestart: true,
      watch: false, // 生产不 watch：部署用 startOrReload，避免 dist 变动中途重启任务
      watch_delay: 500,
      ignore_watch: ["node_modules", "test", "*.log"],
      out_file: path.join(logDirectory, "ai-service.log"),
      error_file: path.join(logDirectory, "ai-service-error.log"),
      env: {
        NODE_ENV: "production",
        NODE_OPTIONS: "--max-old-space-size=1024",
      },
    },
  ],
};
