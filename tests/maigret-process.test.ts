import { afterEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ exec: vi.fn() }));
vi.mock("node:child_process", () => ({ execFile: mocks.exec }));
import { runMaigret } from "@/lib/tools/maigret";
import { runSherlock } from "@/lib/tools/sherlock";
afterEach(() => vi.unstubAllEnvs());

describe("Maigret process boundary", () => {
  it("runs the fixed Sherlock bridge in the same bounded process boundary",async()=>{
    mocks.exec.mockImplementation((_file,_args,_options,callback)=>callback(null,'{"checked":1}',""));
    await runSherlock("example");
    const [,args,options]=mocks.exec.mock.calls[0]!;
    expect(args[1]).toMatch(/scripts[\\/]sherlock_lookup\.py$/);
    expect(args[2]).toBe("example");expect(options).toMatchObject({shell:false,timeout:110000});
  });
  it("uses fixed script arguments and resource bounds without passing application credentials", async () => {
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "secret-service-key");
    vi.stubEnv("USER_SCANNER_API_KEY", "unused-secret");
    mocks.exec.mockImplementation((_file, _args, _options, callback) => callback(null, '{"checked":1}', ""));
    const signal = new AbortController().signal;
    await expect(runMaigret("example", signal)).resolves.toEqual({checked:1});
    const [,args,options] = mocks.exec.mock.calls[0]!;
    expect(args[0]).toBe("-I");
    expect(args[1]).toMatch(/scripts[\\/]maigret_lookup\.py$/);
    expect(args[2]).toBe("example");
    expect(options).toMatchObject({shell:false,windowsHide:true,timeout:110000,maxBuffer:262144,signal});
    expect(JSON.stringify(options.env)).not.toContain("secret");
  });
  it("classifies a missing interpreter without returning its raw path or stderr", async () => {
    mocks.exec.mockImplementation((_file,_args,_options,callback)=>callback({code:"ENOENT"},"","private path"));
    await expect(runMaigret("example")).rejects.toThrow("PYTHON_NOT_FOUND");
  });
  it("propagates a structured missing-package code without traceback", async () => {
    mocks.exec.mockImplementation((_file,_args,_options,callback)=>callback({code:1},'{"error":"MAIGRET_NOT_INSTALLED"}',"private traceback"));
    await expect(runMaigret("example")).rejects.toThrow("MAIGRET_NOT_INSTALLED");
  });
});
