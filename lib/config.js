'use strict';

const fs = require('fs');
const path = require('path');
const os = require('os');

const CONFIG_DIR = path.join(os.homedir(), '.shit-agent-proxy');
const CONFIG_FILE = path.join(CONFIG_DIR, 'config.json');
const PID_FILE = path.join(CONFIG_DIR, 'proxy.pid');

const DEFAULTS = {
  port: 8787,
  target: '',
  maxRetries: 30,
  baseDelay: 3000,
  maxDelay: 120000,
  jitter: 5000,
  retryOn: [429, 502, 503, 529],
};

function ensureDir() {
  if (!fs.existsSync(CONFIG_DIR)) {
    fs.mkdirSync(CONFIG_DIR, { recursive: true });
  }
}

function load() {
  ensureDir();
  if (fs.existsSync(CONFIG_FILE)) {
    try {
      const raw = fs.readFileSync(CONFIG_FILE, 'utf8');
      return { ...DEFAULTS, ...JSON.parse(raw) };
    } catch {
      return { ...DEFAULTS };
    }
  }
  return { ...DEFAULTS };
}

function save(cfg) {
  ensureDir();
  const merged = { ...DEFAULTS, ...cfg };
  fs.writeFileSync(CONFIG_FILE, JSON.stringify(merged, null, 2) + '\n');
  return merged;
}

function set(key, value) {
  const cfg = load();
  // Auto-convert numeric values
  if (['port', 'maxRetries', 'baseDelay', 'maxDelay', 'jitter'].includes(key)) {
    const num = parseInt(value, 10);
    if (isNaN(num)) {
      throw new Error(`"${key}" must be a number, got "${value}"`);
    }
    cfg[key] = num;
  } else if (key === 'retryOn') {
    cfg[key] = value.split(',').map(s => parseInt(s.trim(), 10));
  } else {
    cfg[key] = value;
  }
  return save(cfg);
}

function writePid(pid) {
  ensureDir();
  fs.writeFileSync(PID_FILE, String(pid));
}

function readPid() {
  if (fs.existsSync(PID_FILE)) {
    try {
      return parseInt(fs.readFileSync(PID_FILE, 'utf8').trim(), 10);
    } catch {
      return null;
    }
  }
  return null;
}

function removePid() {
  if (fs.existsSync(PID_FILE)) {
    fs.unlinkSync(PID_FILE);
  }
}

function isRunning(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

module.exports = {
  DEFAULTS,
  CONFIG_DIR,
  CONFIG_FILE,
  PID_FILE,
  load,
  save,
  set,
  writePid,
  readPid,
  removePid,
  isRunning,
};
