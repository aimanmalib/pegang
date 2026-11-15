// deploy/uptime.sh: one failed run is quiet, the second in a row sends one warn, the same warn is not repeated the same
// UTC day, and recovery sends one info. The probe and notifier are replaced by test commands; no docker, no network.
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync, chmodSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

const SCRIPT = resolve(__dirname, "../../deploy/uptime.sh");
const dirs: string[] = [];
afterEach(() => dirs.splice(0).forEach((d) => rmSync(d, { recursive: true, force: true })));

function setup() {
  const dir = mkdtempSync(join(tmpdir(), "pegang-uptime-"));
  dirs.push(dir);
  const sent = join(dir, "sent.txt");
  const notify = join(dir, "notify.sh");
  writeFileSync(notify, `#!/bin/sh\nprintf '%s|%s\\n' "$2" "$1" >> "${sent}"\n`);
  chmodSync(notify, 0o755);
  const run = (healthy: boolean, now: number) =>
    execFileSync("bash", [SCRIPT], {
      env: { PATH: "/usr/bin:/bin", HOME: dir, UPTIME_STATE: join(dir, "state"), UPTIME_NOTIFY: notify, UPTIME_NOW: String(now), UPTIME_PROBE: healthy ? "true" : "false" },
    });
  const lines = () => (existsSync(sent) ? readFileSync(sent, "utf8").trim().split("\n") : []);
  return { run, lines };
}

const T0 = Date.UTC(2026, 10, 16, 3, 0) / 1000;

describe("uptime watch", () => {
  it("warns once after two failures in a row and reports recovery once", () => {
    const { run, lines } = setup();
    run(false, T0);
    expect(lines()).toEqual([]);
    run(false, T0 + 300);
    expect(lines()).toHaveLength(1);
    expect(lines()[0]).toMatch(/^warn\|Pegang tidak sihat/);
    run(false, T0 + 600);
    expect(lines()).toHaveLength(1);
    run(true, T0 + 900);
    expect(lines()).toHaveLength(2);
    expect(lines()[1]).toMatch(/^info\|Pegang sihat semula/);
    run(false, T0 + 1200);
    run(false, T0 + 1500);
    expect(lines()).toHaveLength(2);
  });

  it("a single failure between healthy runs stays quiet", () => {
    const { run, lines } = setup();
    run(true, T0);
    run(false, T0 + 300);
    run(true, T0 + 600);
    expect(lines()).toEqual([]);
  });
});
