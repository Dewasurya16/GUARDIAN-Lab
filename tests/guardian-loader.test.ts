import { afterEach, describe, expect, it, vi } from "vitest";
import {
  GUARDIAN_LOADER_CONFIG,
  GUARDIAN_LOADER_PALETTES,
  GUARDIAN_LOADER_SCRIPT,
  type GuardianLoaderHandle,
} from "@/components/theme/guardian-loader-script";

interface MockNode {
  id: string;
  tagName: string;
  style: Record<string, string>;
  attributes: Record<string, string>;
  children: MockNode[];
  parentNode: MockNode | null;
  isConnected: boolean;
  readonly clientWidth: number;
  readonly clientHeight: number;
  width: number;
  height: number;
  textContent: string;
  listeners: Record<string, Array<(e?: unknown) => void>>;
  setAttribute: (k: string, v: string) => void;
  appendChild: (child: MockNode) => MockNode;
  remove: () => void;
  addEventListener: (type: string, cb: (e?: unknown) => void) => void;
  getBoundingClientRect: () => { left: number; top: number };
  getContext: (type: string) => unknown;
}

// clientWidth/clientHeight force a synchronous layout in a real browser; the loader runs during hydration.
const layoutReads = { count: 0 };

function createMockNode(tagName: string, webglMock?: unknown): MockNode {
  const node: MockNode = {
    id: "",
    tagName,
    style: {},
    attributes: {},
    children: [],
    parentNode: null,
    isConnected: true,
    get clientWidth() {
      layoutReads.count += 1;
      return 1440;
    },
    get clientHeight() {
      layoutReads.count += 1;
      return 900;
    },
    width: 0,
    height: 0,
    textContent: "",
    listeners: {},
    setAttribute(k, v) {
      this.attributes[k] = v;
    },
    appendChild(child: MockNode) {
      child.parentNode = this;
      child.isConnected = true;
      this.children.push(child);
      return child;
    },
    remove() {
      this.isConnected = false;
      if (this.parentNode) {
        this.parentNode.children = this.parentNode.children.filter((c) => c !== this);
        this.parentNode = null;
      }
    },
    addEventListener(type, cb) {
      this.listeners[type] = this.listeners[type] ?? [];
      this.listeners[type].push(cb);
    },
    getBoundingClientRect: () => ({ left: 0, top: 0 }),
    getContext(type: string) {
      if (type === "webgl") return webglMock ?? null;
      if (type === "2d") {
        const canvas = { width: 100, height: 40 };
        return {
          canvas,
          font: "",
          fillStyle: "",
          measureText: () => ({ width: 90, actualBoundingBoxAscent: 140 }),
          fillText: () => undefined,
          getImageData: (_x: number, _y: number, w: number, h: number) => {
            const data = new Uint8ClampedArray(w * h * 4);
            const mid = (Math.floor(h / 2) * w + Math.floor(w / 2)) * 4;
            data[mid + 3] = 255;
            return { data };
          },
        };
      }
      return null;
    },
  };
  return node;
}

function runLoaderInMockDom(options: {
  theme: "light" | "dark";
  readyState: "loading" | "complete";
  withWebGL?: boolean;
  coarsePointer?: boolean;
  devicePixelRatio?: number;
  cores?: number;
}) {
  const body = createMockNode("BODY");
  const loaderRoot = createMockNode("DIV");
  loaderRoot.id = "loader-root";
  body.appendChild(loaderRoot);

  const loseContext = vi.fn();
  const recordedUniforms: Record<string, number> = {};
  let drawCalls = 0;
  const webglMock = options.withWebGL
    ? {
        VERTEX_SHADER: 1,
        FRAGMENT_SHADER: 2,
        COMPILE_STATUS: 3,
        LINK_STATUS: 4,
        ARRAY_BUFFER: 5,
        STATIC_DRAW: 6,
        COLOR_BUFFER_BIT: 7,
        BLEND: 8,
        ONE: 9,
        ONE_MINUS_SRC_ALPHA: 10,
        FLOAT: 11,
        POINTS: 12,
        createProgram: () => ({}),
        createShader: () => ({}),
        shaderSource: () => undefined,
        compileShader: () => undefined,
        getShaderParameter: () => true,
        attachShader: () => undefined,
        linkProgram: () => undefined,
        getProgramParameter: () => true,
        createBuffer: () => ({}),
        getUniformLocation: (_p: unknown, name: string) => name,
        getAttribLocation: () => 0,
        bindBuffer: () => undefined,
        bufferData: () => undefined,
        viewport: () => undefined,
        clearColor: () => undefined,
        clear: () => undefined,
        enable: () => undefined,
        blendFunc: () => undefined,
        useProgram: () => undefined,
        enableVertexAttribArray: () => undefined,
        vertexAttribPointer: () => undefined,
        uniform2f: () => undefined,
        uniform1f: (loc: string, val: number) => {
          recordedUniforms[loc] = val;
        },
        uniform3fv: () => undefined,
        drawArrays: () => {
          drawCalls += 1;
        },
        getExtension: (name: string) =>
          name === "WEBGL_lose_context" ? { loseContext } : null,
      }
    : null;

  const loadListeners: Array<() => void> = [];
  const rafQueue: Array<(now: number) => void> = [];
  const mockWindow: {
    devicePixelRatio: number;
    __guardiansSerbuk?: {
      start: (cfg?: {
        initialReady?: boolean;
        bindWindowLoad?: boolean;
        settleMs?: number;
        fallbackReadyMs?: number;
      }) => GuardianLoaderHandle | null;
    };
  } = { devicePixelRatio: options.devicePixelRatio ?? 1 };

  const mockDocument = {
    readyState: options.readyState,
    documentElement: { dataset: { theme: options.theme } },
    getElementById: (id: string) => {
      if (id === "loader-root" && loaderRoot.isConnected) return loaderRoot;
      if (id === "loader") {
        return loaderRoot.children.find((c) => c.id === "loader" && c.isConnected) ?? null;
      }
      return null;
    },
    createElement: (tag: string) => createMockNode(tag.toUpperCase(), webglMock),
  };

  const runner = new Function(
    "document",
    "window",
    "matchMedia",
    "addEventListener",
    "removeEventListener",
    "requestAnimationFrame",
    "innerWidth",
    "innerHeight",
    "navigator",
    GUARDIAN_LOADER_SCRIPT,
  );

  runner(
    mockDocument,
    mockWindow,
    (query: string) => ({
      matches: query.includes("pointer: coarse") ? Boolean(options.coarsePointer) : false,
    }),
    (type: string, cb: () => void) => {
      if (type === "load") loadListeners.push(cb);
    },
    (type: string, cb: () => void) => {
      if (type === "load") {
        const idx = loadListeners.indexOf(cb);
        if (idx >= 0) loadListeners.splice(idx, 1);
      }
    },
    (cb: (now: number) => void) => {
      rafQueue.push(cb);
      return rafQueue.length;
    },
    1440,
    900,
    { hardwareConcurrency: options.cores ?? 8 },
  );

  return {
    body,
    loaderRoot,
    mockWindow,
    recordedUniforms,
    drawCalls: () => drawCalls,
    getLoader: () => mockDocument.getElementById("loader"),
    getCanvas: () => mockDocument.getElementById("loader")?.children[0],
    loseContext,
    fireLoad: () => {
      for (const cb of [...loadListeners]) cb();
    },
    tickFrame: (nowMs: number) => {
      const batch = rafQueue.splice(0, rafQueue.length);
      for (const cb of batch) cb(nowMs);
    },
  };
}

describe("GUARDIAN Adaptive WebGL Powder Loader", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("compiles as valid JavaScript with no syntax errors", () => {
    expect(() => new Function(GUARDIAN_LOADER_SCRIPT)).not.toThrow();
  });

  it("preserves word GUARDIANS, dim 0.55, and 12s/25s safety guards", () => {
    expect(GUARDIAN_LOADER_CONFIG.word).toBe("GUARDIANS");
    expect(GUARDIAN_LOADER_CONFIG.dim).toBe(0.55);
    expect(GUARDIAN_LOADER_CONFIG.fallbackReadyMs).toBe(12000);
    expect(GUARDIAN_LOADER_CONFIG.forceRemoveMs).toBe(25000);

    expect(GUARDIAN_LOADER_SCRIPT).toContain('word:"GUARDIANS"');
    expect(GUARDIAN_LOADER_SCRIPT).toContain("dim:0.55");
    expect(GUARDIAN_LOADER_SCRIPT).toContain("12000");
    expect(GUARDIAN_LOADER_SCRIPT).toContain("25000");
    expect(GUARDIAN_LOADER_SCRIPT).toContain("try{");
    expect(GUARDIAN_LOADER_SCRIPT).toContain("catch(e){remove()}");
  });

  it("uses darkened dim veils in both Light Mode and Dark Mode", () => {
    expect(GUARDIAN_LOADER_PALETTES.light.backdropRgb).toBe("18,30,24");
    expect(GUARDIAN_LOADER_PALETTES.dark.backdropRgb).toBe("10,9,8");
  });

  it("adapts smoothly to slow loads: holds below 86% while loading, then locks to 100% and clears right after load", () => {
    vi.useFakeTimers();

    const sim = runLoaderInMockDom({
      theme: "light",
      readyState: "loading",
      withWebGL: true,
    });
    expect(sim.getLoader()?.style.background).toBe("rgba(18,30,24,0.550)");

    // Slow network: 3.5s passes without window load -> stays mounted & uP smoothly approaches < 0.86
    sim.tickFrame(0);
    sim.tickFrame(1200);
    expect(sim.recordedUniforms.uP).toBeGreaterThan(0.5);
    expect(sim.recordedUniforms.uP).toBeLessThan(0.86);
    sim.tickFrame(3500);
    expect(sim.getLoader()).not.toBeNull();
    expect(sim.recordedUniforms.uP).toBeLessThan(0.865);

    // Page finishes loading at t=3500ms -> catches up quickly (~180ms) + settles (130ms) -> clears!
    sim.fireLoad();
    sim.tickFrame(3520);
    sim.tickFrame(3720);
    expect(sim.recordedUniforms.uP).toBe(1);
    sim.tickFrame(3860);
    expect(sim.getLoader()).toBeNull();
    expect(sim.loaderRoot.isConnected).toBe(true);
    expect(sim.loseContext).toHaveBeenCalledTimes(1);
  });

  it("adapts crisply to fast page navigation without forcing a long 1500ms stall, and prevents duplicate loaders", () => {
    vi.useFakeTimers();

    const sim = runLoaderInMockDom({
      theme: "dark",
      readyState: "complete",
      withWebGL: true,
    });
    // Complete initial fast cached refresh (< 700ms total!)
    sim.tickFrame(0);
    sim.tickFrame(500);
    sim.tickFrame(650);
    expect(sim.getLoader()).toBeNull();
    expect(sim.loseContext).toHaveBeenCalledTimes(1);

    // Start route transition #1, then rapid click starts #2 cleanly without duplicates
    sim.mockWindow.__guardiansSerbuk?.start({ initialReady: false, bindWindowLoad: false });
    const nav2 = sim.mockWindow.__guardiansSerbuk?.start({
      initialReady: false,
      bindWindowLoad: false,
    });
    expect(sim.loaderRoot.children).toHaveLength(1);
    expect(sim.loseContext).toHaveBeenCalledTimes(2);

    // Destination route paints fast at t=1150ms (150ms after nav2 started at t=1000ms)
    sim.tickFrame(1000);
    sim.tickFrame(1150);
    nav2?.markReady();

    // Still smoothly forming right after markReady
    sim.tickFrame(1300);
    expect(sim.getLoader()).not.toBeNull();

    // Finishes forming + settles cleanly well under 1000ms total!
    sim.tickFrame(1650);
    sim.tickFrame(1880);
    expect(sim.getLoader()).toBeNull();
    expect(sim.loaderRoot.isConnected).toBe(true);
    expect(sim.loseContext).toHaveBeenCalledTimes(3);
  });

  it("never forces a layout read inside its animation frames (it runs while React hydrates)", () => {
    vi.useFakeTimers();
    const sim = runLoaderInMockDom({ theme: "light", readyState: "loading", withWebGL: true });
    layoutReads.count = 0;
    sim.tickFrame(0);
    sim.tickFrame(16);
    sim.tickFrame(32);
    expect(sim.recordedUniforms.uP).toBeGreaterThan(0);
    expect(layoutReads.count).toBe(0);
  });

  it("renders at up to 2x density and every frame on a capable desktop", () => {
    vi.useFakeTimers();
    const sim = runLoaderInMockDom({ theme: "light", readyState: "loading", withWebGL: true, devicePixelRatio: 2 });
    for (const t of [0, 16, 32, 48]) sim.tickFrame(t);
    expect(sim.getCanvas()?.width).toBe(2880);
    expect(sim.drawCalls()).toBe(8);
  });

  it("drops to 1x density and ~30 fps on touch devices so it does not starve hydration", () => {
    vi.useFakeTimers();
    const sim = runLoaderInMockDom({
      theme: "light",
      readyState: "loading",
      withWebGL: true,
      devicePixelRatio: 2,
      coarsePointer: true,
    });
    for (const t of [0, 16, 32, 48]) sim.tickFrame(t);
    expect(sim.getCanvas()?.width).toBe(1440);
    expect(sim.drawCalls()).toBe(4);
  });

  it("treats a machine with 4 or fewer threads as low-power too", () => {
    vi.useFakeTimers();
    const sim = runLoaderInMockDom({ theme: "dark", readyState: "loading", withWebGL: true, devicePixelRatio: 2, cores: 4 });
    sim.tickFrame(0);
    expect(sim.getCanvas()?.width).toBe(1440);
  });

  it("falls back safely via 12s ready timeout and plain() non-WebGL mode", () => {
    vi.useFakeTimers();

    const stuckSim = runLoaderInMockDom({
      theme: "dark",
      readyState: "loading",
      withWebGL: false,
    });
    expect(stuckSim.getLoader()?.children[0]?.textContent).toBe("GUARDIANS");

    vi.advanceTimersByTime(5000);
    expect(stuckSim.getLoader()).not.toBeNull();

    vi.advanceTimersByTime(7200);
    expect(stuckSim.getLoader()).toBeNull();
    expect(stuckSim.loaderRoot.isConnected).toBe(true);
  });
});
