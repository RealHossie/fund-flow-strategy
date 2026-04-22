#!/usr/bin/env node
/**
 * 极简 .env 加载器（无外部依赖）
 * 在 require 时自动加载项目根目录下的 .env 文件
 * 已存在的 process.env 不会被覆盖
 */

const fs = require('fs');
const path = require('path');

let _loaded = false;

function loadEnv(envPath) {
  if (_loaded) return;
  _loaded = true;

  const file = envPath || path.join(__dirname, '..', '.env');
  if (!fs.existsSync(file)) return;

  const content = fs.readFileSync(file, 'utf8');
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq < 0) continue;
    const key = line.slice(0, eq).trim();
    let val = line.slice(eq + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    if (!(key in process.env)) {
      process.env[key] = val;
    }
  }
}

function requireEnv(name) {
  loadEnv();
  const v = process.env[name];
  if (!v) {
    throw new Error(`缺少环境变量 ${name}，请在 .env 中配置（参考 .env.example）`);
  }
  return v;
}

loadEnv();

module.exports = { loadEnv, requireEnv };
