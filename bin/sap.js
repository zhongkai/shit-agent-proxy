#!/usr/bin/env node
'use strict';

const { spawn } = require('child_process');
const config = require('../lib/config');
const logger = require('../lib/logger');
const { createProxy } = require('../lib/proxy');

const HELP = `
  shit-agent-proxy (sap) — Transparent retry proxy for Claude Code

  Usage:
    sap start [options]       Start the proxy (foreground)
    sap start -d [options]    Start the proxy (daemon / background)
    sap stop                  Stop the daemon
    sap status                Show proxy status
    sap config                Show current config
    sap config set <k> <v>    Update a config value
    sap help                  Show this help

  Start options:
    -t, --target <url>        Upstream API URL (required on first run)
    -p, --port <n>            Listen port (default: 8787)
    -d, --daemon              Run in background
    --max-retries <n>         Max retry count (default: 30)
    --base-delay <ms>         Base backoff delay in ms (default: 3000)
    --max-delay <ms>          Max backoff delay in ms (default: 120000)
    --jitter <ms>             Random jitter range in ms (default: 5000)

  Examples:
    sap start -t https://api.example.com
    sap start -t https://api.example.com -p 9000 --max-retries 50 -d
    sap config set maxRetries 50
    sap stop
`;

// ── arg parser ──────────────────────────────────────────────────────────────

function parseArgs(argv) {
  const args = { _: [] };
  let i = 0;
  while (i < argv.length) {
    const a = argv[i];
    if (a === '-t' || a === '--target') { args.target = argv[++i]; }
    else if (a === '-p' || a === '--port') { args.port = parseInt(argv[++i], 10); }
    else if (a === '-d' || a === '--daemon') { args.daemon = true; }
    else if (a === '--max-retries') { args.maxRetries = parseInt(argv[++i], 10); }
    else if (a === '--base-delay') { args.baseDelay = parseInt(argv[++i], 10); }
    else if (a === '--max-delay') { args.maxDelay = parseInt(argv[++i], 10); }
    else if (a === '--jitter') { args.jitter = parseInt(argv[++i], 10); }
    else { args._.push(a); }
    i++;
  }
  return args;
}

// ── commands ────────────────────────────────────────────────────────────────

function cmdStart(args) {
  const cfg = config.load();

  // CLI flags override config
  if (args.target) cfg.target = args.target;
  if (args.port) cfg.port = args.port;
  if (args.maxRetries) cfg.maxRetries = args.maxRetries;
  if (args.baseDelay) cfg.baseDelay = args.baseDelay;
  if (args.maxDelay) cfg.maxDelay = args.maxDelay;
  if (args.jitter) cfg.jitter = args.jitter;

  if (!cfg.target) {
    console.error('Error: --target <url> is required (upstream API URL)');
    console.error('Example: sap start -t https://api.example.com');
    process.exit(1);
  }

  // Save for next time
  config.save(cfg);

  // Check if already running
  const existingPid = config.readPid();
  if (existingPid && config.isRunning(existingPid)) {
    console.error(`Proxy already running (PID ${existingPid}). Run "sap stop" first.`);
    process.exit(1);
  }

  // Daemon mode: re-spawn detached
  if (args.daemon) {
    const child = spawn(process.execPath, [__filename, 'start', '-t', cfg.target, '-p', String(cfg.port),
      '--max-retries', String(cfg.maxRetries), '--base-delay', String(cfg.baseDelay),
      '--max-delay', String(cfg.maxDelay), '--jitter', String(cfg.jitter),
    ], {
      detached: true,
      stdio: 'ignore',
    });
    child.unref();
    config.writePid(child.pid);

    console.log('');
    console.log(`  shit-agent-proxy started (daemon PID: ${child.pid})`);
    console.log('');
    console.log(`  Proxy:  http://127.0.0.1:${cfg.port}`);
    console.log(`  Target: ${cfg.target}`);
    console.log('');
    console.log(`  Set in Claude Code (~/.claude/settings.json) env:`);
    console.log(`  "ANTHROPIC_BASE_URL": "http://127.0.0.1:${cfg.port}"`);
    console.log('');
    console.log(`  Run "sap stop" to stop, "sap status" to check.`);
    console.log('');
    process.exit(0);
  }

  // Foreground mode
  const server = createProxy(cfg.target, cfg);

  server.listen(cfg.port, '127.0.0.1', () => {
    config.writePid(process.pid);
    logger.banner(cfg.port, cfg.target, cfg);
  });

  server.on('error', (err) => {
    if (err.code === 'EADDRINUSE') {
      console.error(`Error: port ${cfg.port} already in use. Use -p to pick another port.`);
    } else {
      console.error(`Server error: ${err.message}`);
    }
    process.exit(1);
  });

  const cleanup = () => {
    config.removePid();
    server.close();
    process.exit(0);
  };
  process.on('SIGINT', cleanup);
  process.on('SIGTERM', cleanup);
}

function cmdStop() {
  const pid = config.readPid();
  if (!pid) {
    console.log('No running proxy found.');
    return;
  }
  if (!config.isRunning(pid)) {
    console.log(`Stale PID file (PID ${pid} not running). Cleaning up.`);
    config.removePid();
    return;
  }
  try {
    process.kill(pid, 'SIGTERM');
    config.removePid();
    console.log(`Proxy stopped (PID ${pid}).`);
  } catch (err) {
    console.error(`Failed to stop PID ${pid}: ${err.message}`);
  }
}

function cmdStatus() {
  const cfg = config.load();
  const pid = config.readPid();
  const running = pid && config.isRunning(pid);

  console.log('');
  console.log(`  Status:  ${running ? '\x1b[32mrunning\x1b[0m (PID ' + pid + ')' : '\x1b[90mstopped\x1b[0m'}`);
  if (cfg.target) {
    console.log(`  Proxy:   http://127.0.0.1:${cfg.port}`);
    console.log(`  Target:  ${cfg.target}`);
  }
  console.log(`  Retry:   max=${cfg.maxRetries} base=${cfg.baseDelay}ms max_delay=${cfg.maxDelay}ms jitter=${cfg.jitter}ms`);
  console.log(`  Config:  ${config.CONFIG_FILE}`);
  console.log('');
}

function cmdConfig(args) {
  if (args._[1] === 'set') {
    const key = args._[2];
    const value = args._[3];
    if (!key || value === undefined) {
      console.error('Usage: sap config set <key> <value>');
      console.error('Keys: target, port, maxRetries, baseDelay, maxDelay, jitter, retryOn');
      process.exit(1);
    }
    const cfg = config.set(key, value);
    console.log(`Set ${key} = ${cfg[key]}`);
    return;
  }

  // Show config
  const cfg = config.load();
  console.log(JSON.stringify(cfg, null, 2));
}

// ── main ────────────────────────────────────────────────────────────────────

const args = parseArgs(process.argv.slice(2));
const cmd = args._[0];

switch (cmd) {
  case 'start':
    cmdStart(args);
    break;
  case 'stop':
    cmdStop();
    break;
  case 'status':
    cmdStatus();
    break;
  case 'config':
    cmdConfig(args);
    break;
  case 'help':
  case '--help':
  case '-h':
  case undefined:
    console.log(HELP);
    break;
  default:
    console.error(`Unknown command: ${cmd}`);
    console.log(HELP);
    process.exit(1);
}
