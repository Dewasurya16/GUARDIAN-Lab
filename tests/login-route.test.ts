import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks=vi.hoisted(()=>({signIn:vi.fn(),signOut:vi.fn(),profile:vi.fn(),client:vi.fn(),configured:vi.fn(),simulation:vi.fn(),warn:vi.fn(),error:vi.fn(),recaptchaStatus:vi.fn(),verifyRecaptcha:vi.fn()}));
vi.mock("@/lib/db/connection-mode",()=>({isSupabaseConfigured:mocks.configured,isSimulationModeAllowed:mocks.simulation}));
vi.mock("@/lib/db/supabase-server",()=>({createSupabaseServerClient:mocks.client}));
vi.mock("@/lib/logger",()=>({createChildLogger:()=>({warn:mocks.warn,error:mocks.error})}));
vi.mock("@/lib/auth/recaptcha",()=>({getRecaptchaConfigStatus:mocks.recaptchaStatus,verifyRecaptchaToken:mocks.verifyRecaptcha}));
import { POST } from "@/app/api/auth/login/route";
import { fakeAccessToken } from "./helpers/fake-jwt";

const request=(body:unknown={mode:"supabase",email:" admin@example.com ",password:"Correct Password! "})=>new Request("http://localhost/api/auth/login",{method:"POST",body:JSON.stringify(body)});
beforeEach(()=>{
  mocks.configured.mockReturnValue(true);
  mocks.simulation.mockReturnValue(false);
  mocks.recaptchaStatus.mockReturnValue("disabled");
  mocks.verifyRecaptcha.mockResolvedValue({ok:true});
  mocks.signIn.mockReset();
  mocks.signOut.mockReset();
  mocks.profile.mockReset();
  mocks.warn.mockReset();
  mocks.error.mockReset();
  mocks.verifyRecaptcha.mockClear();
  mocks.signIn.mockResolvedValue({data:{user:{id:"admin-1"}},error:null});
  mocks.signOut.mockResolvedValue({error:null});
  mocks.profile.mockResolvedValue({data:{role:"admin",is_active:true},error:null});
  mocks.client.mockResolvedValue({auth:{signInWithPassword:mocks.signIn,signOut:mocks.signOut},from:()=>({select:()=>({eq:()=>({maybeSingle:mocks.profile})})})});
});

describe("Supabase login error handling",()=>{
  it.each([
    [{name:"AuthApiError",code:"invalid_credentials",status:400},401,"INVALID_CREDENTIALS"],
    [{name:"AuthRetryableFetchError",status:0},503,"AUTH_SERVICE_UNAVAILABLE"],
    [{name:"AuthRetryableFetchError",status:503},503,"AUTH_SERVICE_UNAVAILABLE"],
    [{name:"AuthApiError",code:"unexpected_failure",status:500},503,"AUTH_SERVICE_UNAVAILABLE"],
    [{name:"AuthApiError",code:"email_not_confirmed",status:400},403,"EMAIL_NOT_CONFIRMED"],
    [{name:"AuthApiError",code:"over_request_rate_limit",status:429},429,"AUTH_RATE_LIMITED"],
    [{name:"AuthApiError",code:"user_banned",status:403},403,"ACCOUNT_RESTRICTED"],
  ])("maps %j to the right error category",async(error,status,code)=>{
    mocks.signIn.mockResolvedValue({data:{user:null},error:{...error,message:"upstream private secret"}});
    const response=await POST(request());
    expect(response.status).toBe(status);
    const body=await response.json();
    expect(body.error.code).toBe(code);
    expect(JSON.stringify(body)).not.toContain("upstream private secret");
    if(status===503) expect(body.error.code).not.toBe("INVALID_CREDENTIALS");
    expect(mocks.profile).not.toHaveBeenCalled();
    expect(JSON.stringify(mocks.warn.mock.calls)).not.toContain("Correct Password");
  });
  it("accepts an active authenticated admin and preserves password whitespace exactly",async()=>{
    const response=await POST(request());
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ok:true,mode:"supabase",role:"admin"});
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(mocks.signIn).toHaveBeenCalledWith({email:"admin@example.com",password:"Correct Password! "});
  });
  it("distinguishes profile-query outages from inactive accounts and clears the local session",async()=>{
    mocks.profile.mockResolvedValue({data:null,error:{code:"PGRST000"}});
    const response=await POST(request());
    expect(response.status).toBe(503);
    expect((await response.json()).error.code).toBe("PROFILE_LOOKUP_FAILED");
    expect(mocks.signOut).toHaveBeenCalledWith({scope:"local"});
  });
  it.each([null,{role:"admin",is_active:false}])("denies missing or inactive analyst profiles",async profile=>{
    mocks.profile.mockResolvedValue({data:profile,error:null});
    const response=await POST(request());
    expect(response.status).toBe(403);
    expect((await response.json()).error.code).toBe("ACCOUNT_INACTIVE");
    expect(mocks.signOut).toHaveBeenCalledWith({scope:"local"});
  });
  it("does not call a missing user response bad credentials",async()=>{
    mocks.signIn.mockResolvedValue({data:{user:null},error:null});
    const response=await POST(request());
    expect(response.status).toBe(503);
    expect((await response.json()).error.code).toBe("AUTH_SERVICE_UNAVAILABLE");
  });
  it("rejects malformed input before contacting Supabase",async()=>{
    expect((await POST(new Request("http://localhost",{method:"POST",body:"{"}))).status).toBe(422);
    expect((await POST(request({mode:"supabase",email:"invalid",password:"short"}))).status).toBe(422);
    expect(mocks.signIn).not.toHaveBeenCalled();
  });
  it("does not fall back to simulation when Supabase is configured",async()=>{
    const response=await POST(request({mode:"simulation",role:"admin"}));
    expect(response.status).toBe(403);
    expect(mocks.signIn).not.toHaveBeenCalled();
  });
  it.each([
    [[{id:"f1",status:"verified",factor_type:"totp"}],"verify_mfa"],
    [[],"enroll_mfa"],
    [[{id:"f2",status:"unverified",factor_type:"totp"}],"enroll_mfa"],
    [undefined,"enroll_mfa"],
  ])("after the password, sends an account with factors %j to %s",async(factors,nextStep)=>{
    mocks.signIn.mockResolvedValue({data:{user:{id:"admin-1",factors},session:{access_token:fakeAccessToken({aal:"aal1"})}},error:null});
    const body=await (await POST(request())).json();
    expect(body).toMatchObject({ok:true,nextStep});
  });
  it("names the dashboard only when the issued token is already aal2",async()=>{
    mocks.signIn.mockResolvedValue({data:{user:{id:"admin-1",factors:[{id:"f1",status:"verified"}]},session:{access_token:fakeAccessToken({aal:"aal2"})}},error:null});
    expect((await (await POST(request())).json()).nextStep).toBe("dashboard");
  });
  it("blocks Supabase login before calling signIn when reCAPTCHA is enabled and verification fails",async()=>{
    mocks.recaptchaStatus.mockReturnValue("enabled");
    mocks.verifyRecaptcha.mockResolvedValue({ok:false,status:400,code:"CAPTCHA_INVALID",message:"Verifikasi reCAPTCHA gagal."});
    const response=await POST(request({mode:"supabase",email:"admin@example.com",password:"Correct Password!",recaptchaToken:"bad-token"}));
    expect(response.status).toBe(400);
    expect((await response.json()).error.code).toBe("CAPTCHA_INVALID");
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(mocks.signIn).not.toHaveBeenCalled();
  });
  it("fails closed with 503 when reCAPTCHA is half-configured on the server",async()=>{
    mocks.recaptchaStatus.mockReturnValue("misconfigured");
    const response=await POST(request());
    expect(response.status).toBe(503);
    expect((await response.json()).error.code).toBe("CAPTCHA_MISCONFIGURED");
    expect(mocks.signIn).not.toHaveBeenCalled();
  });
  it("proceeds to Supabase signIn when reCAPTCHA verification succeeds",async()=>{
    mocks.recaptchaStatus.mockReturnValue("enabled");
    mocks.verifyRecaptcha.mockResolvedValue({ok:true});
    const req=new Request("http://localhost/api/auth/login",{
      method:"POST",
      headers:{"x-forwarded-for":"203.0.113.42, 10.0.0.1"},
      body:JSON.stringify({mode:"supabase",email:"admin@example.com",password:"Correct Password!",recaptchaToken:"good-token"}),
    });
    const response=await POST(req);
    expect(response.status).toBe(200);
    expect(mocks.verifyRecaptcha).toHaveBeenCalledWith({token:"good-token",remoteIp:"203.0.113.42"});
    expect(mocks.signIn).toHaveBeenCalledTimes(1);
  });
});
