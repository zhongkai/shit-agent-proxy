'use strict';

const http = require('http');
const https = require('https');
const { URL } = require('url');
const logger = require('./logger');

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

function calculateDelay(attempt, opts) {
  const exp = Math.min(opts.baseDelay * Math.pow(2, attempt), opts.maxDelay);
  const jitter = Math.floor(Math.random() * opts.jitter);
  return exp + jitter;
}

function makeRequest(client, targetUrl, method, path, headers, body) {
  return new Promise((resolve, reject) => {
    const opts = {
      hostname: targetUrl.hostname,
      port: targetUrl.port || (targetUrl.protocol === 'https:' ? 443 : 80),
      path,
      method,
      headers,
    };

    const proxyReq = client.request(opts, resolve);
    proxyReq.on('error', reject);

    if (body && body.length > 0) {
      proxyReq.write(body);
    }
    proxyReq.end();
  });
}

const RETRYABLE_STATUS = new Set([429, 502, 503, 529]);

function createProxy(target, opts) {
  const targetUrl = new URL(target);
  const client = targetUrl.protocol === 'https:' ? https : http;

  let stats = { total: 0, retried: 0, failed: 0, active: 0 };

  const server = http.createServer(async (req, res) => {
    stats.total++;
    stats.active++;

    const bodyChunks = [];
    for await (const chunk of req) {
      bodyChunks.push(chunk);
    }
    const body = Buffer.concat(bodyChunks);

    // Build forwarding headers — pass through everything as-is
    const forwardHeaders = { ...req.headers };
    // Update host to target
    forwardHeaders.host = targetUrl.host;

    const requestPath = req.url;

    let lastError = null;

    for (let attempt = 0; attempt <= opts.maxRetries; attempt++) {
      try {
        const proxyRes = await makeRequest(
          client,
          targetUrl,
          req.method,
          requestPath,
          forwardHeaders,
          body
        );

        if (RETRYABLE_STATUS.has(proxyRes.statusCode) && attempt < opts.maxRetries) {
          // Drain the error response body
          const errChunks = [];
          for await (const chunk of proxyRes) {
            errChunks.push(chunk);
          }
          const errBody = Buffer.concat(errChunks).toString();

          // Check Retry-After header
          let delay;
          const retryAfter = proxyRes.headers['retry-after'];
          if (retryAfter) {
            const parsed = parseInt(retryAfter, 10);
            delay = isNaN(parsed) ? calculateDelay(attempt, opts) : parsed * 1000;
          } else {
            delay = calculateDelay(attempt, opts);
          }

          stats.retried++;
          logger.retry(proxyRes.statusCode, attempt + 1, opts.maxRetries, delay, requestPath, errBody);

          await sleep(delay);
          continue;
        }

        // Forward the response headers, status, and body as-is
        const responseHeaders = { ...proxyRes.headers };
        res.writeHead(proxyRes.statusCode, responseHeaders);
        proxyRes.pipe(res);
        stats.active--;

        if (attempt > 0) {
          logger.success(requestPath, attempt);
        }
        return;
      } catch (err) {
        lastError = err;

        if (attempt < opts.maxRetries) {
          const delay = calculateDelay(attempt, opts);
          stats.retried++;
          logger.error(err.message, attempt + 1, opts.maxRetries, delay, requestPath);
          await sleep(delay);
          continue;
        }
      }
    }

    // All retries exhausted
    stats.failed++;
    stats.active--;
    logger.exhausted(requestPath, opts.maxRetries, lastError);

    if (!res.headersSent) {
      res.writeHead(502, { 'content-type': 'application/json' });
      res.end(JSON.stringify({
        error: {
          type: 'proxy_error',
          message: `All ${opts.maxRetries} retries exhausted. Last error: ${lastError?.message || 'unknown'}`,
        },
      }));
    }
  });

  server.getStats = () => ({ ...stats });

  return server;
}

module.exports = { createProxy };
