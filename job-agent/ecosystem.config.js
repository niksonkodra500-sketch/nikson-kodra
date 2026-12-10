// PM2 config: pm2 start ecosystem.config.js && pm2 save && pm2 startup
module.exports = {
  apps: [
    {
      name: "job-agent",
      script: "live-agent.mjs",
      args: "--port 8787 --interval 10",
      cwd: __dirname,
      autorestart: true,
      watch: false,
      max_restarts: 999,
      restart_delay: 5000,
      out_file: "agent.log",
      error_file: "agent.log",
      merge_logs: true,
    },
  ],
};
