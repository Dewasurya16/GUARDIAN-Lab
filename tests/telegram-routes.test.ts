import { afterEach,describe,expect,it,vi } from "vitest";
const mocks=vi.hoisted(()=>({session:vi.fn(),issue:vi.fn(),revoke:vi.fn(),handle:vi.fn(),preview:vi.fn(),claim:vi.fn(),api:vi.fn()}));
vi.mock("@/lib/auth/session",()=>({getCurrentAnalystSession:mocks.session}));
vi.mock("@/lib/telegram/store",()=>({telegramStore:{issue:mocks.issue,revokeUser:mocks.revoke,previewPairing:mocks.preview,claimPairing:mocks.claim}}));
vi.mock("@/lib/telegram/bot",()=>({handleTelegramUpdate:mocks.handle,telegramApi:mocks.api}));
import { POST as webhook } from "@/app/api/telegram/webhook/route";
import { POST as link,DELETE as unlink } from "@/app/api/telegram/link/route";
afterEach(()=>vi.unstubAllEnvs());
describe("Telegram HTTP boundaries",()=>{
  it("rejects missing or wrong webhook secrets before parsing or handling",async()=>{
    vi.stubEnv("TELEGRAM_WEBHOOK_SECRET","a".repeat(32));
    for(const secret of ["","bad","b".repeat(32)])expect((await webhook(new Request("https://app/api/telegram/webhook",{method:"POST",headers:{"x-telegram-bot-api-secret-token":secret},body:'{}'}))).status).toBe(401);
    expect(mocks.handle).not.toHaveBeenCalled();
  });
  it("bounds webhook payloads and accepts authenticated updates",async()=>{
    const secret="a".repeat(32);vi.stubEnv("TELEGRAM_WEBHOOK_SECRET",secret);
    const request=(body:string)=>new Request("https://app/api/telegram/webhook",{method:"POST",headers:{"x-telegram-bot-api-secret-token":secret},body});
    expect((await webhook(request('x'.repeat(17000)))).status).toBe(413);
    expect((await webhook(request('{'))).status).toBe(400);
    expect((await webhook(request('{"update_id":1}'))).status).toBe(200);expect(mocks.handle).toHaveBeenCalledWith({update_id:1});
  });
  it("requires same-origin request and an active real session to issue a code",async()=>{
    const request=(origin?:string)=>new Request("https://app/api/telegram/link",{method:"POST",headers:origin?{origin}:{}});
    expect((await link(request("https://evil.example"))).status).toBe(403);
    for(const session of [{status:"unauthenticated"},{status:"inactive"},{status:"authenticated",session:{isSimulation:true}}]){mocks.session.mockResolvedValue(session);expect((await link(request("https://app"))).status).toBe(401);}
    expect(mocks.issue).not.toHaveBeenCalled();
  });
  it("binds generated codes and revocation to the current user only",async()=>{
    vi.stubEnv("TELEGRAM_BOT_TOKEN","123:test");vi.stubEnv("TELEGRAM_APP_URL","https://guardian.example");
    mocks.session.mockResolvedValue({status:"authenticated",session:{userId:"verified-user",isSimulation:false}});mocks.issue.mockResolvedValue("code");
    const request=(method:string)=>new Request("https://app/api/telegram/link",{method,headers:{origin:"https://app"},body:JSON.stringify({userId:"attacker"})});
    const response=await link(request("POST"));expect(response.status).toBe(200);expect(response.headers.get("Cache-Control")).toBe("no-store");expect(mocks.issue).toHaveBeenCalledWith("verified-user");
    expect((await unlink(request("DELETE"))).status).toBe(200);expect(mocks.revoke).toHaveBeenCalledWith("verified-user");
  });
  it("accepts the browser HTTPS origin forwarded by a reverse proxy",async()=>{
    vi.stubEnv("TELEGRAM_BOT_TOKEN","123:test");vi.stubEnv("TELEGRAM_APP_URL","https://guardian.example");
    mocks.session.mockResolvedValue({status:"authenticated",session:{userId:"verified-user",isSimulation:false}});mocks.issue.mockResolvedValue("code");
    const request=(method:string)=>new Request("http://localhost:3001/api/telegram/link",{method,headers:{origin:"https://tunnel.example","x-forwarded-proto":"https","x-forwarded-host":"tunnel.example"}});
    const response=await link(request("POST"));
    expect(response.status).toBe(200);expect(await response.json()).toEqual({code:"code",expiresIn:600});
    expect((await unlink(request("DELETE"))).status).toBe(200);
  });
  it("rejects HTTP forwarded origins and origins that differ from the proxy host",async()=>{
    vi.stubEnv("TELEGRAM_APP_URL","https://guardian.example");
    for(const [origin,proto] of [["http://tunnel.example","http"],["https://evil.example","https"]] as const){
      const request=new Request("http://localhost:3001/api/telegram/link",{method:"POST",headers:{origin,"x-forwarded-proto":proto,"x-forwarded-host":"tunnel.example"}});
      expect((await link(request)).status).toBe(403);
    }
    expect(mocks.issue).not.toHaveBeenCalled();
  });
  it("confirms bot-issued codes for the session user on a local HTTP origin and notifies Telegram",async()=>{
    vi.stubEnv("TELEGRAM_APP_URL","");
    mocks.session.mockResolvedValue({status:"authenticated",session:{userId:"verified-user",isSimulation:false}});
    mocks.preview.mockResolvedValue({status:"ok",telegramName:"@analis",expiresAt:1});
    mocks.claim.mockResolvedValue({status:"linked",telegramId:"42",telegramName:"@analis"});mocks.api.mockResolvedValue(undefined);
    const request=(body:object)=>new Request("http://localhost:3001/api/telegram/link",{method:"POST",headers:{origin:"http://localhost:3001"},body:JSON.stringify(body)});
    expect(await (await link(request({action:"preview",code:"ABCD-EFGH",userId:"attacker"}))).json()).toEqual({telegramName:"@analis",expiresAt:1});
    expect(mocks.preview).toHaveBeenCalledWith("ABCD-EFGH","verified-user");
    expect((await link(request({action:"confirm",code:"ABCD-EFGH"}))).status).toBe(200);
    expect(mocks.claim).toHaveBeenCalledWith("ABCD-EFGH","verified-user");
    expect(mocks.api).toHaveBeenCalledWith("sendMessage",expect.objectContaining({chat_id:42}));
  });
  it("reports invalid and locked bot-issued codes without linking",async()=>{
    mocks.session.mockResolvedValue({status:"authenticated",session:{userId:"verified-user",isSimulation:false}});mocks.api.mockClear();
    const request=()=>new Request("http://localhost:3001/api/telegram/link",{method:"POST",headers:{origin:"http://localhost:3001"},body:JSON.stringify({action:"confirm",code:"ZZZZZZZZ"})});
    mocks.claim.mockResolvedValueOnce({status:"invalid"});expect((await link(request())).status).toBe(404);
    mocks.claim.mockResolvedValueOnce({status:"locked"});expect((await link(request())).status).toBe(429);
    expect(mocks.api).not.toHaveBeenCalled();
  });
});
