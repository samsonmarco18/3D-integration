#!/usr/bin/env bun
/**
 * Fleet simulator — posts plausible telemetry for the seeded, approved devices
 * so the monitoring dashboard and the 3D blueprint show live status.
 *
 *   bun run simulate [--server http://127.0.0.1:8787] [--interval 15]
 */
const args = process.argv.slice(2);
const arg = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i !== -1 && args[i + 1] ? args[i + 1] : fallback;
};

const SERVER = arg("server", "http://127.0.0.1:8787");
const INTERVAL = Number(arg("interval", 15)) * 1000;

// seeded approved devices; add your own machine's uid to the list to include it
const FLEET = [
  { uid: "dev-a1f3-1001", host: "ELENA-MBP", cpu: 32, mem: 58, disk: 410 },
  { uid: "dev-b2c4-1002", host: "TOMAS-X1", cpu: 64, mem: 72, disk: 200 },
  { uid: "dev-c3d5-1003", host: "AIKO-LAT", cpu: 86, mem: 90, disk: 21 },
  { uid: "dev-d4e6-1004", host: "MARCUS-MBA", cpu: 24, mem: 52, disk: 298 },
  { uid: "dev-e5f7-1024", host: "PE-R750", cpu: 91, mem: 85, disk: 4.6 },
  // NAS-01 intentionally omitted: it stays offline to exercise the alert path
];

const jitter = (v, spread) => Math.max(1, Math.min(99, v + (Math.random() - 0.5) * spread));

async function tick() {
  for (const d of FLEET) {
    const body = {
      device_uid: d.uid,
      cpu: Math.round(jitter(d.cpu, 14)),
      mem: Math.round(jitter(d.mem, 10)),
      disk_free: +jitter(d.disk, 1.5).toFixed(1),
      uptime_hours: 120 + Math.random() * 80,
    };
    try {
      await fetch(SERVER + "/api/agent/checkin", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
    } catch {
      console.log("server unreachable — is `bun run server` running?");
      return;
    }
  }
  console.log(`[sim] check-in round complete (${FLEET.length} devices)`);
}

await tick();
setInterval(tick, INTERVAL);
