// PrivilegeCheck tests (vitest + Testing Library + jsdom). Run where the folder is vendored
// (web/src/privilege-check/). fetch is stubbed: nothing here calls a network.
import { render, screen, waitFor, fireEvent, cleanup } from "@testing-library/react";
import { afterEach, describe, expect, test, vi } from "vitest";
import PrivilegeCheck from "./PrivilegeCheck";

const json = (body, status = 200) => ({ ok: status < 400, status, json: async () => body });

const LISTED = {
  gateway: "https://gateway.example", app: "demo-door", caller: "demo_agent",
  listing: { ok: true, ms: 12, tools: [{ name: "whoami" }, { name: "echo" }], serverInfo: { name: "fake" } },
  refusal: { ok: false, refusal: { layer: "policy", status: 403, message: "not granted" } },
};
const REFUSED = {
  gateway: "https://gateway.example", app: "demo-door", caller: "demo_agent",
  listing: { ok: false, refusal: { layer: "key", status: 401, message: "bad key" } },
};

// A lab answers GET /api/info, then POST /api/gateway-check.
function stub({ info = { realAvailable: true }, check = json(LISTED), infoFails = false } = {}) {
  const fn = vi.fn(async (url) => {
    if (String(url).endsWith("/api/info")) { if (infoFails) throw new Error("network down"); return json(info); }
    return check;
  });
  vi.stubGlobal("fetch", fn);
  return fn;
}

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe("PrivilegeCheck without onResult (default behaviour)", () => {
  test("renders the listing and the refusal probe, and makes the same two calls", async () => {
    const fn = stub();
    render(<PrivilegeCheck />);
    await screen.findByText(/2 tools in 12 ms/);
    expect(screen.getByText("demo_agent")).toBeInTheDocument();
    expect(fn.mock.calls.map((c) => c[0])).toEqual(["/api/info", "/api/gateway-check"]);
  });
});

describe("PrivilegeCheck in Mock, with no Real mode, and with extra headers", () => {
  test("skipInMock: Real is set up but the lab runs in Mock: no gateway call, a Mock note, onResult hears phase mock", async () => {
    const fn = stub({ info: { realAvailable: true, source: "mock" } });
    const onResult = vi.fn();
    render(<PrivilegeCheck skipInMock onResult={onResult} />);
    await screen.findByText(/Mock mode: no gateway call is made/);
    expect(fn.mock.calls.map((c) => c[0])).toEqual(["/api/info"]);
    expect(onResult).toHaveBeenCalledWith({ phase: "mock", reason: expect.stringMatching(/Mock mode/) });
  });

  test("without skipInMock a lab reporting source mock still runs the check (in some labs source is the auth mode)", async () => {
    const fn = stub({ info: { realAvailable: true, source: "mock" } });
    render(<PrivilegeCheck />);
    await screen.findByText(/2 tools in 12 ms/);
    expect(fn.mock.calls.map((c) => c[0])).toEqual(["/api/info", "/api/gateway-check"]);
  });

  test("the same info with source real still runs the check", async () => {
    const fn = stub({ info: { realAvailable: true, source: "real" } });
    render(<PrivilegeCheck skipInMock />);
    await screen.findByText(/2 tools in 12 ms/);
    expect(fn.mock.calls.map((c) => c[0])).toEqual(["/api/info", "/api/gateway-check"]);
  });

  test("a lab whose /api/info has no realAvailable at all has no Real mode: the card renders nothing, onResult still hears it", async () => {
    const fn = stub({ info: { mode: "mock" } });
    const onResult = vi.fn();
    const { container } = render(<PrivilegeCheck onResult={onResult} />);
    await waitFor(() => expect(onResult).toHaveBeenCalledTimes(1));
    expect(container.querySelector('[data-testid="privilege-check"]')).toBeNull();
    expect(screen.queryByText(/Real is not configured/)).toBeNull();
    expect(fn).toHaveBeenCalledTimes(1);
    expect(onResult.mock.calls[0][0]).toEqual({ phase: "not-configured", reason: "Real is not available here." });
  });

  test("realAvailable false with no reason does not claim a setup step is missing", async () => {
    stub({ info: { realAvailable: false } });
    render(<PrivilegeCheck />);
    await screen.findByText("Real is not available here.");
    expect(screen.queryByText(/not configured/)).toBeNull();
  });

  test("headers (object) go on both calls and never replace content-type or accept", async () => {
    const fn = stub();
    render(<PrivilegeCheck headers={{ "x-arm-token": "abc" }} />);
    await screen.findByText(/2 tools in 12 ms/);
    const [info, check] = fn.mock.calls;
    expect(info[1].headers).toMatchObject({ "x-arm-token": "abc", accept: "application/json" });
    expect(check[1].headers).toMatchObject({ "x-arm-token": "abc", "content-type": "application/json", accept: "application/json" });
  });

  test("headers as a function is read at call time, a throwing one adds nothing, and a new function each render does not re-run the check", async () => {
    const fn = stub();
    const good = vi.fn(() => ({ "x-arm-token": "late" }));
    const { rerender } = render(<PrivilegeCheck headers={good} />);
    await screen.findByText(/2 tools in 12 ms/);
    expect(fn.mock.calls[1][1].headers["x-arm-token"]).toBe("late");
    rerender(<PrivilegeCheck headers={() => ({ "x-arm-token": "other" })} />);
    expect(fn).toHaveBeenCalledTimes(2);
    cleanup();
    const fn2 = stub();
    render(<PrivilegeCheck headers={() => { throw new Error("lab bug"); }} />);
    await screen.findByText(/2 tools in 12 ms/);
    expect(fn2.mock.calls[1][1].headers).toEqual({ "content-type": "application/json", accept: "application/json" });
  });
});

describe("PrivilegeCheck headers guards", () => {
  test("a non-plain-object result (string, array, promise) adds nothing, and a lab cannot replace accept or content-type in any case", async () => {
    for (const bad of ["abc", ["x"], Promise.resolve({ "x-a": "1" })]) {
      const fn = stub();
      render(<PrivilegeCheck headers={() => bad} />);
      await screen.findByText(/2 tools in 12 ms/);
      expect(fn.mock.calls[1][1].headers).toEqual({ "content-type": "application/json", accept: "application/json" });
      cleanup(); vi.unstubAllGlobals();
    }
    const fn = stub();
    render(<PrivilegeCheck headers={{ Accept: "text/html", "Content-Type": "text/plain", "x-arm-token": "t" }} />);
    await screen.findByText(/2 tools in 12 ms/);
    expect(fn.mock.calls[1][1].headers).toEqual({ "x-arm-token": "t", "content-type": "application/json", accept: "application/json" });
  });
});

describe("PrivilegeCheck onResult", () => {
  test("success: called once with the object the card renders", async () => {
    stub();
    const onResult = vi.fn();
    render(<PrivilegeCheck onResult={onResult} />);
    await screen.findByText(/2 tools in 12 ms/);
    expect(onResult).toHaveBeenCalledTimes(1);
    expect(onResult).toHaveBeenCalledWith({ phase: "done", ...LISTED });
  });

  test("refusal: a gateway refusal is a completed check and is passed on with its refusal shape", async () => {
    stub({ check: json(REFUSED) });
    const onResult = vi.fn();
    render(<PrivilegeCheck onResult={onResult} />);
    await screen.findByText(/was refused by the gateway/);
    expect(onResult).toHaveBeenCalledTimes(1);
    expect(onResult).toHaveBeenCalledWith({ phase: "done", ...REFUSED });
  });

  test("error: the lab answering with an error status is passed on with the reason the card shows", async () => {
    stub({ check: json({ message: "Real is not set up" }, 409) });
    const onResult = vi.fn();
    render(<PrivilegeCheck onResult={onResult} />);
    await screen.findByRole("alert");
    expect(screen.getByRole("alert")).toHaveTextContent("Real is not set up");
    expect(onResult).toHaveBeenCalledTimes(1);
    expect(onResult).toHaveBeenCalledWith({ phase: "error", reason: "Real is not set up" });
  });

  test("error: a thrown fetch is passed on too, once", async () => {
    stub({ infoFails: true });
    const onResult = vi.fn();
    render(<PrivilegeCheck onResult={onResult} />);
    await screen.findByRole("alert");
    expect(onResult).toHaveBeenCalledTimes(1);
    expect(onResult).toHaveBeenCalledWith({ phase: "error", reason: "network down" });
  });

  test("not configured: passed on with the honest reason, and the gateway is never called", async () => {
    const fn = stub({ info: { realAvailable: false, realReason: "Set the gateway settings." } });
    const onResult = vi.fn();
    render(<PrivilegeCheck onResult={onResult} />);
    await screen.findByText("Set the gateway settings.");
    expect(onResult).toHaveBeenCalledTimes(1);
    expect(onResult).toHaveBeenCalledWith({ phase: "not-configured", reason: "Set the gateway settings." });
    expect(fn).toHaveBeenCalledTimes(1);
  });

  test("not called while the check is still running", async () => {
    let release;
    const fn = vi.fn(async (url) => {
      if (String(url).endsWith("/api/info")) return json({ realAvailable: true });
      await new Promise((r) => { release = r; });
      return json(LISTED);
    });
    vi.stubGlobal("fetch", fn);
    const onResult = vi.fn();
    render(<PrivilegeCheck onResult={onResult} />);
    await waitFor(() => expect(fn).toHaveBeenCalledTimes(2));
    expect(onResult).not.toHaveBeenCalled();
    release();
    await waitFor(() => expect(onResult).toHaveBeenCalledTimes(1));
  });

  test("Run the gateway check again: one more call per completed check, none extra on a re-render", async () => {
    stub();
    const onResult = vi.fn();
    const { rerender } = render(<PrivilegeCheck onResult={onResult} />);
    await screen.findByText(/2 tools in 12 ms/);
    const next = vi.fn();
    rerender(<PrivilegeCheck onResult={next} />);
    expect(onResult).toHaveBeenCalledTimes(1);
    expect(next).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Run the gateway check" }));
    await waitFor(() => expect(next).toHaveBeenCalledTimes(1));
    expect(onResult).toHaveBeenCalledTimes(1);
  });

  test("a callback that throws does not change what the card shows or fire a second time", async () => {
    stub();
    const onResult = vi.fn(() => { throw new Error("lab bug"); });
    render(<PrivilegeCheck onResult={onResult} />);
    await screen.findByText(/2 tools in 12 ms/);
    expect(screen.queryByRole("alert")).toBeNull();
    expect(onResult).toHaveBeenCalledTimes(1);
  });
});
