'use strict';

const GRAY = '\x1b[90m';
const RED = '\x1b[31m';
const YELLOW = '\x1b[33m';
const GREEN = '\x1b[32m';
const CYAN = '\x1b[36m';
const BOLD = '\x1b[1m';
const RESET = '\x1b[0m';

function ts() {
  return new Date().toLocaleTimeString('en-US', { hour12: false });
}

function truncate(str, max = 120) {
  if (!str) return '';
  const oneLine = str.replace(/\n/g, ' ').trim();
  return oneLine.length > max ? oneLine.slice(0, max) + '...' : oneLine;
}

const logger = {
  info(msg) {
    console.log(`${GRAY}${ts()}${RESET} ${CYAN}[INFO]${RESET} ${msg}`);
  },

  retry(statusCode, attempt, maxRetries, delayMs, path, errBody) {
    const delaySec = (delayMs / 1000).toFixed(1);
    const snippet = truncate(errBody, 100);
    console.log(
      `${GRAY}${ts()}${RESET} ${YELLOW}[${statusCode}]${RESET} ` +
      `${BOLD}retry ${attempt}/${maxRetries}${RESET} ` +
      `sleep ${delaySec}s  ${GRAY}${path}${RESET}` +
      (snippet ? `\n${GRAY}       └─ ${snippet}${RESET}` : '')
    );
  },

  error(msg, attempt, maxRetries, delayMs, path) {
    const delaySec = (delayMs / 1000).toFixed(1);
    console.log(
      `${GRAY}${ts()}${RESET} ${RED}[ERR]${RESET} ` +
      `${BOLD}retry ${attempt}/${maxRetries}${RESET} ` +
      `sleep ${delaySec}s  ${GRAY}${path}${RESET}\n` +
      `${GRAY}       └─ ${msg}${RESET}`
    );
  },

  success(path, attempts) {
    console.log(
      `${GRAY}${ts()}${RESET} ${GREEN}[OK]${RESET} ` +
      `recovered after ${attempts} retries  ${GRAY}${path}${RESET}`
    );
  },

  exhausted(path, maxRetries, lastError) {
    console.log(
      `${GRAY}${ts()}${RESET} ${RED}[FAIL]${RESET} ` +
      `${BOLD}all ${maxRetries} retries exhausted${RESET}  ${GRAY}${path}${RESET}\n` +
      `${GRAY}       └─ ${lastError?.message || 'unknown error'}${RESET}`
    );
  },

  banner(port, target, opts) {
    console.log('');
    console.log(`  ${BOLD}shit-agent-proxy${RESET} ${GRAY}v1.0.0${RESET}`);
    console.log('');
    console.log(`  ${CYAN}Proxy${RESET}   http://127.0.0.1:${port}`);
    console.log(`  ${CYAN}Target${RESET}  ${target}`);
    console.log(`  ${CYAN}Retry${RESET}   max=${opts.maxRetries} base=${opts.baseDelay}ms max_delay=${opts.maxDelay}ms`);
    console.log('');
    console.log(`  ${GRAY}Set in Claude Code (~/.claude/settings.json):${RESET}`);
    console.log(`  ${GREEN}"ANTHROPIC_BASE_URL": "http://127.0.0.1:${port}"${RESET}`);
    console.log('');
    console.log(`  ${GRAY}Press Ctrl+C to stop${RESET}`);
    console.log('');
  },
};

module.exports = logger;
