#!/usr/bin/env bun
/**
 * MERIDIAN ITOPS device agent.
 *
 *   bun run agent -- --server http://127.0.0.1:8787 --token meridian-enroll-dev
 *
 * Runs on a workstation / server, registers itself once (IT approves it in the
 * dashboard) and then reports health telemetry on an interval.
 */
import os from "node:os";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

const args = process.argv.slice(2);
const arg = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i !== -1 && args[i + 1] ? args[i + 1] : fallback;
};

const SERVER = arg("server", process.env.MERIDIAN_SERVER || "http://127.0.0.1:8787");
const TOKEN = arg("token", process.env.MERIDIAN_ENROLL_TOKEN || "meridian-enroll-dev");
const INTERVAL = Number(arg("interval", 60)) * 1000;
const STATE = path.join(import.meta.dir, ".device.json");

function machineFingerprint() {
  const id = [os.hostname(), os.platform(), os.arch(), os.cpus()[0]?.model].join("|");
  return crypto.createHash("sha1").update(id).digest("hex").slice(0, 12);
}

function diskFreeGb() {
  try {
    const s = fs.statfsSync(process.platform === "win32" ? "C:\\" : "/");
    return +((s.bavail * s.bsize) / 1024 ** 3).toFixed(1);
  } catch {
    return 0;
  }
}

let lastCpu = os.cpus();
function cpuPercent() {
  const next = os.cpus();
  let idle = 0;
  let total = 0;
  next.forEach((c, i) => {
    const prev = lastCpu[i]?.times || { idle: 0, user: 0, nice: 0, sys: 0, irq: 0 };
    const t = c.times;
    idle += t.idle - prev.idle;
    total +=
      t.user - prev.user + (t.nice - prev.nice) + (t.sys - prev.sys) + (t.irq - prev.irq) + (t.idle - prev.idle);
  });
  lastCpu = next;
  return total > 0 ? Math.round((1 - idle / total) * 100) : 0;
}

const payload = () => ({
  cpu: cpuPercent(),
  mem: Math.round(((os.totalmem() - os.freemem()) / os.totalmem()) * 100),
  disk_free: diskFreeGb(),
  uptime_hours: +(os.uptime() / 3600).toFixed(1),
});

async function post(pathname, body) {
  const res = await fetch(SERVER + pathname, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  return { status: res.status, data: await res.json().catch(() => ({})) };
}

async function register() {
  const body = {
    enrollment_token: TOKEN,
    device_uid: `dev-${machineFingerprint()}`,
    hostname: os.hostname().slice(0, 40),
    os: `${os.type()} ${os.release()}`,
    cpu: os.cpus()[0]?.model?.trim().slice(0, 60) || "Unknown CPU",
    ram_gb: Math.round(os.totalmem() / 1024 ** 3),
    disk_gb: Math.round(diskFreeGb()),
    agent_version: "1.4.0",
  };
  const { status, data } = await post("/api/agent/register", body);
  if (status >= 400) throw new Error(data.error || `Registration failed (${status})`);
  fs.writeFileSync(STATE, JSON.stringify({ device_uid: body.device_uid, hostname: body.hostname }, null, 2));
  console.log(`[agent] ${body.hostname} → registration status: ${data.status}`);
  return body.device_uid;
}

const uid = fs.existsSync(STATE)
  ? JSON.parse(fs.readFileSync(STATE, "utf8")).device_uid
  : await register();

console.log(`[agent] reporting to ${SERVER} every ${INTERVAL / 1000}s as ${uid}`);

async function tick() {
  try {
    const { status, data } = await post("/api/agent/checkin", { device_uid: uid, ...payload() });
    if (status >= 400) console.error("[agent]", data.error || status);
    else if (data.accepted === false) console.log(`[agent] awaiting IT approval (status: ${data.status})`);
    else process.stdout.write(".");
  } catch (err) {
    console.error("\n[agent] server unreachable:", err.message);
  }
}

await tick();
setInterval(tick, INTERVAL);
