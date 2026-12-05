// 실제 호출 확인 스크립트(scripts/check/api.mjs)가 제대로 판정하는지 가짜 서버로 점검한다. 외부 서비스는 부르지 않는다.

import { spawn } from "node:child_process";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";

const SCRIPT = fileURLToPath(new URL("../scripts/check/api.mjs", import.meta.url));

type Scenario = {
  /** 시간표에서 추정값으로 표시할 구간 [출발 지점, 도착 지점] */
  estimated?: [number, number];
  roadEnds?: { index: number; lat: number; lng: number; meters: number }[];
};

let server: Server | undefined;
afterEach(() => {
  server?.close();
});

/** 앱의 서버 API와 같은 모양으로 답하는 가짜 서버를 띄우고 스크립트를 한 번 돌린다 */
async function runScript(scenario: Scenario) {
  let legPoints: { lat: number; lng: number }[] = [];
  server = createServer((req, res) => {
    let text = "";
    req.on("data", (c) => (text += c));
    req.on("end", () => {
      const send = (status: number, body: unknown, headers: Record<string, string> = {}) => {
        res.writeHead(status, { "Content-Type": "application/json", ...headers });
        res.end(JSON.stringify(body));
      };
      if (req.url === "/") return send(307, {}, { Location: "/login" });
      if (req.url === "/api/auth") return send(200, { ok: true }, { "Set-Cookie": "survey_session=t; Path=/" });
      if (!req.headers.cookie) return send(401, {});
      const body = JSON.parse(text);
      if (req.url === "/api/geocode") {
        return send(200, { results: body.addresses.map((address: string, i: number) => ({ address, status: "found", coord: { lat: 35.1 + i / 100, lng: 129 } })) });
      }
      if (req.url === "/api/matrix") {
        const grid = <T>(value: (i: number, j: number) => T) => body.points.map((_: unknown, i: number) => body.points.map((__: unknown, j: number) => value(i, j)));
        const [from, to] = scenario.estimated ?? [-1, -1];
        return send(200, { minutes: grid(() => 5), km: grid(() => 1), estimated: grid((i, j) => i === from && j === to), roadEnds: scenario.roadEnds ?? [], noRoad: [] });
      }
      legPoints = body.points;
      return send(200, { legs: body.points.slice(1).map((to: object, i: number) => ({ ok: true, minutes: 5, km: 1, endGapMeters: 10, path: [body.points[i], to] })) });
    });
  });
  await new Promise<void>((resolve) => server!.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;

  const child = spawn(process.execPath, [SCRIPT, `http://127.0.0.1:${port}`], { env: { ...process.env, ACCESS_CODE: "test-code-only" } });
  let output = "";
  child.stdout.on("data", (c) => (output += c));
  child.stderr.on("data", (c) => (output += c));
  const exitCode = await new Promise<number | null>((resolve) => child.on("close", resolve));
  return { exitCode, output, legPoints };
}

describe("scripts/check/api.mjs — 서버 API 확인의 판정", () => {
  it("추정값이 없으면 통과한다", async () => {
    const r = await runScript({});
    expect(r.output).toContain("추정값 0/20구간");
    expect(r.exitCode).toBe(0);
  });

  it("추정값 구간이 하나라도 있으면 실패한다", async () => {
    const r = await runScript({ estimated: [1, 2] });
    expect(r.output).toContain("추정값 1/20구간");
    expect(r.exitCode).toBe(1);
  });

  it("도로 끝이 있는 필지는 앱처럼 도로 끝 좌표로 구간 값을 묻는다", async () => {
    const r = await runScript({ roadEnds: [{ index: 2, lat: 35.5, lng: 129.5, meters: 120 }] });
    expect(r.legPoints[2]).toEqual({ lat: 35.5, lng: 129.5 });
  });
});
