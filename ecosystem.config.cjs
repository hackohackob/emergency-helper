// PM2: pm2 start ecosystem.config.cjs   Настройките са в .env до този файл.
module.exports = { apps: [{ name: 'emergency-helper', cwd: __dirname, script: 'server.js', interpreter: process.execPath, node_args: '--env-file=.env --disable-warning=ExperimentalWarning', autorestart: true, max_memory_restart: '250M', time: true }] };
