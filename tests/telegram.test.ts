import { afterEach,beforeEach,describe,expect,it,vi } from "vitest";
import { mkdtemp,rm,readFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { createTelegramStore } from "@/lib/telegram/store";
import { handleTelegramUpdate } from "@/lib/telegram/bot";
import { featureKeyboard,telegramFeatures,appOrigin } from "@/lib/telegram/catalog";
const featureExecution=vi.hoisted(()=>vi.fn().mockResolvedValue("Feature result"));
const qrExecution=vi.hoisted(()=>vi.fn().mockResolvedValue("QR result"));
vi.mock("@/lib/telegram/executor",()=>({executeTelegramFeature:featureExecution,executeTelegramQr:qrExecution}));
const directories:string[]=[];
async function store(now?:()=>number){const dir=await mkdtemp(path.join(os.tmpdir(),"guardian-telegram-"));directories.push(dir);return {dir,store:createTelegramStore(dir,now)};}
afterEach(async()=>{vi.unstubAllEnvs();await Promise.all(directories.splice(0).map(dir=>rm(dir,{recursive:true,force:true})));});
// restoreMocks resets the executor mocks after each test; every test starts from these results.
beforeEach(()=>{featureExecution.mockResolvedValue("Feature result");qrExecution.mockResolvedValue("QR result");});
const update=(text:string,id=1,user=42)=>({update_id:id,message:{message_id:id,from:{id:user},chat:{id:user,type:"private"},text}});
async function dependencies(){const {store:s}=await store();return {store:s,send:vi.fn().mockResolvedValue(undefined),active:vi.fn().mockResolvedValue(true),route:vi.fn().mockResolvedValue({feature:"phishing",ai:true}),role:vi.fn().mockResolvedValue("soc_analyst")};}
describe("Telegram account linking",()=>{
  it("persists only a hash, consumes once, and locks concurrent redemptions across store instances",async()=>{
    const {dir,store:s}=await store();const code=await s.issue("user-a");
    expect(await readFile(path.join(dir,"state.json"),"utf8")).not.toContain(code);
    const other=createTelegramStore(dir);
    const result=await Promise.all([s.redeem(code,"42"),other.redeem(code,"43")]);
    expect(result.filter(Boolean)).toHaveLength(1);expect(await s.redeem(code,"44")).toBe(false);
  });
  it("expires codes and sessions, and invalidates an older issued code",async()=>{
    let now=1;const {store:s}=await store(()=>now);
    const first=await s.issue("user");const second=await s.issue("user");expect(await s.redeem(first,"1")).toBe(false);
    now+=600001;expect(await s.redeem(second,"1")).toBe(false);
    const third=await s.issue("user");expect(await s.redeem(third,"1")).toBe(true);
    now+=86400001;expect(await s.get("1")).toBeNull();
  });
  it("revokes every linked session and pending code for the application account",async()=>{
    const {store:s}=await store();await s.redeem(await s.issue("user"),"1");const code=await s.issue("user");
    await s.revokeUser("user");expect(await s.get("1")).toBeNull();expect(await s.redeem(code,"2")).toBe(false);
  });
  it("enforces deduplication, per-sender limits and expiry",async()=>{
    let now=1;const {store:s}=await store(()=>now);
    expect(await s.accept(1,"42")).toBe(true);expect(await s.accept(1,"42")).toBe(false);
    for(let id=2;id<=10;id++)expect(await s.accept(id,"42")).toBe(true);
    expect(await s.accept(11,"42")).toBe(false);now+=60001;expect(await s.accept(12,"42")).toBe(true);
  });
});
describe("GuardianLabBot access and menus",()=>{
  it.each(["/login","/login@GuardianLabBot"])("sends the configured HTTPS app link for %s before login",async text=>{
    vi.stubEnv("TELEGRAM_APP_URL","https://guardian.example");const deps=await dependencies();
    await handleTelegramUpdate(update(text),deps);
    const reply=deps.send.mock.calls[0]?.[1];
    expect(reply.text).toContain("https://guardian.example/dashboard/telegram");
    expect(reply.text).toContain("/login KODE");
    expect(reply.reply_markup).toEqual({inline_keyboard:[[{text:"Buka aplikasi untuk kode login",url:"https://guardian.example/dashboard/telegram"}]]});
    expect(deps.route).not.toHaveBeenCalled();expect(deps.active).not.toHaveBeenCalled();
    expect(await deps.store.get("42")).toBeNull();
  });
  it("uses the exact public login URL in the message and button", async () => {
    vi.stubEnv("TELEGRAM_APP_URL", "https://guardian.example");
    vi.stubEnv("TELEGRAM_LOGIN_URL", "https://guardians.my.id/");
    const deps = await dependencies();

    await handleTelegramUpdate(update("/login"), deps);

    const reply = deps.send.mock.calls[0]?.[1];
    expect(reply.text).toContain("https://guardians.my.id/, login");
    expect(reply.reply_markup.inline_keyboard[0][0].url).toBe("https://guardians.my.id/");
    expect(reply.text).not.toContain("guardian.example");
  });
  it("offers a new code through the HTTPS app when redemption fails",async()=>{
    vi.stubEnv("TELEGRAM_APP_URL","https://guardian.example");const deps=await dependencies();
    await handleTelegramUpdate(update("/login "+"a".repeat(32)),deps);
    const reply=deps.send.mock.calls[0]?.[1];
    expect(reply.text).toContain("Kode tidak valid");
    expect(reply.reply_markup.inline_keyboard[0][0].url).toBe("https://guardian.example/dashboard/telegram");
    expect(deps.route).not.toHaveBeenCalled();
  });
  it.each(["","http://guardian.example","https://localhost"])("uses a bot-issued code and no URL button without public HTTPS (%s)",async url=>{
    vi.stubEnv("TELEGRAM_APP_URL",url);vi.stubEnv("TELEGRAM_LOCAL_URL","http://127.0.0.1:3001");const deps=await dependencies();
    await handleTelegramUpdate(update("/login"),deps);
    const text:string=deps.send.mock.calls[0]?.[1].text;
    expect(text).toMatch(/Kode login fitur keamanan: [A-Z2-9]{4}-[A-Z2-9]{4}/);
    expect(text).toContain("http://127.0.0.1:3001/dashboard/telegram");
    expect(deps.send.mock.calls[0]?.[1].reply_markup).toBeUndefined();
    expect(deps.route).not.toHaveBeenCalled();
  });
  it("shows the menu for an already verified user sending /login",async()=>{
    const deps=await dependencies();await deps.store.redeem(await deps.store.issue("user"),"42");
    await handleTelegramUpdate(update("/login"),deps);
    expect(deps.send.mock.calls[0]?.[1].reply_markup.inline_keyboard).toHaveLength(10);
    expect(deps.route).not.toHaveBeenCalled();
  });
  it("answers through AI but does not run security features before login",async()=>{
    vi.stubEnv("TELEGRAM_APP_URL","https://guardian.example");const deps=await dependencies();
    deps.route.mockResolvedValue({feature:"osint_identity",reply:"Saya dapat membantu menjelaskan OSINT.",ai:true});
    await handleTelegramUpdate(update("scan username example"),deps);
    expect(deps.route).toHaveBeenCalledWith("scan username example");
    expect(deps.send.mock.calls[0]?.[1].text).toBe("Saya dapat membantu menjelaskan OSINT.");
    expect(deps.send.mock.calls[1]?.[1].text).toContain("memerlukan akun");
    expect(featureExecution).not.toHaveBeenCalled();
    expect(await deps.store.getPending("42")).toBeNull();
    expect(deps.active).not.toHaveBeenCalled();
    expect(JSON.stringify(deps.send.mock.calls)).not.toContain("web_app");
  });
  it.each(["/start","/ai","/ai@GuardianLabBot","/menu","/help"])("opens public AI chat for %s without an app URL or login",async text=>{
    vi.stubEnv("TELEGRAM_APP_URL","");const deps=await dependencies();
    await handleTelegramUpdate(update(text),deps);
    expect(deps.send.mock.calls[0]?.[1].text).toContain("AI Assistant siap tanpa login");
    expect(JSON.stringify(deps.send.mock.calls)).not.toContain("feature:");
    expect(deps.active).not.toHaveBeenCalled();
    expect(deps.route).not.toHaveBeenCalled();
  });
  it("requires login for direct feature callbacks even when public AI is available",async()=>{
    vi.stubEnv("TELEGRAM_APP_URL","https://guardian.example");const deps=await dependencies();
    await handleTelegramUpdate({update_id:20,callback_query:{id:"scan20",from:{id:42},message:update("/menu").message,data:"feature:web"}},deps);
    expect(deps.send.mock.calls.find(call=>call[0]==="sendMessage")?.[1].text).toContain("/login KODE");
    expect(featureExecution).not.toHaveBeenCalled();expect(deps.route).not.toHaveBeenCalled();
  });
  it("clears stale feature input and answers public conversations without requiring Supabase",async()=>{
    const deps=await dependencies();await deps.store.setPending("42","malware");
    deps.route.mockResolvedValue({feature:null,reply:"Halo! Saya GuardianLabBot.",ai:true});
    await handleTelegramUpdate(update("halo"),deps);
    expect(deps.send.mock.calls[0]?.[1].text).toBe("Halo! Saya GuardianLabBot.");
    expect(deps.active).not.toHaveBeenCalled();expect(featureExecution).not.toHaveBeenCalled();
    expect(await deps.store.getPending("42")).toBeNull();
  });
  it("rejects group, channel, bot and cross-user callback messages",async()=>{
    const deps=await dependencies();
    for(const type of ["group","supergroup","channel"]){const raw=update("/menu");raw.message.chat.type=type;await handleTelegramUpdate(raw,deps);}
    await handleTelegramUpdate({update_id:4,callback_query:{id:"c",from:{id:43},message:update("/menu").message,data:"menu"}},deps);
    await handleTelegramUpdate({update_id:5,message:{...update("/menu").message,from:{id:42,is_bot:true}}},deps);
    expect(deps.send).not.toHaveBeenCalled();expect(deps.route).not.toHaveBeenCalled();
  });
  it("shows the landing-page modules in landing order after account verification",async()=>{
    vi.stubEnv("TELEGRAM_APP_URL","https://guardian.example");const deps=await dependencies();const code=await deps.store.issue("user");
    await handleTelegramUpdate(update('/login '+code),deps);
    expect(deps.active).toHaveBeenCalledWith("user");
    const rows=deps.send.mock.calls[0]?.[1].reply_markup.inline_keyboard as {text:string;callback_data:string}[][];
    expect(rows.map(r=>r[0]!.text)).toEqual(["AI Assistant","Ruang Komando SOC","OSINT Identitas","Phising & Email Detector","QR Phising & QRIS",
      "Malware & File Scan","Web Security Scan","OS Hardening Audit","Data Breach","SS7 Security Scan (segera hadir)"]);
    expect(telegramFeatures.map(f=>f.id)).toEqual(["overview","briefing","audit","osint_identity","phishing","qr","malware","web","hardening","breach","ss7"]);
    const labels=JSON.stringify(rows);
    expect(labels).toContain("menu:soc");expect(labels).not.toContain("feature:overview");
    expect(labels).not.toContain("menu:osint");expect(labels).not.toContain("feature:osint\"");
  });
  it("deactivation revokes the link and never calls AI",async()=>{
    vi.stubEnv("TELEGRAM_APP_URL","https://guardian.example");const deps=await dependencies();await deps.store.redeem(await deps.store.issue("user"),"42");deps.active.mockResolvedValue(false);
    await handleTelegramUpdate(update("/menu"),deps);expect(await deps.store.get("42")).toBeNull();expect(deps.route).not.toHaveBeenCalled();
  });
  it("routes messages through AI after authentication and asks for feature input without a Web App URL",async()=>{
    vi.stubEnv("TELEGRAM_APP_URL","https://guardian.example");const deps=await dependencies();await deps.store.redeem(await deps.store.issue("user"),"42");
    await handleTelegramUpdate(update("cek tautan ini"),deps);
    expect(deps.route).toHaveBeenCalledWith("cek tautan ini");
    expect(deps.send.mock.calls[0]?.[1].text).toContain("AI menyarankan: Phising & Email Detector");
    expect(await deps.store.getPending("42")).toBe("phishing");
    expect(JSON.stringify(deps.send.mock.calls)).not.toContain("web_app");
  });
  it("sends conversational AI replies without starting a feature input flow",async()=>{
    const deps=await dependencies();await deps.store.redeem(await deps.store.issue("user"),"42");
    deps.route.mockResolvedValue({feature:null,reply:"Halo! Saya GuardianLabBot.",ai:true});
    await handleTelegramUpdate(update("halo"),deps);
    expect(deps.send.mock.calls[0]?.[1].text).toBe("Halo! Saya GuardianLabBot.");
    expect(await deps.store.getPending("42")).toBeNull();
  });
  it("includes the AI reply when asking for input for a selected feature",async()=>{
    const deps=await dependencies();await deps.store.redeem(await deps.store.issue("user"),"42");
    deps.route.mockResolvedValue({feature:"web",reply:"Saya bantu memeriksa situs Anda.",ai:true});
    await handleTelegramUpdate(update("scan situs saya"),deps);
    expect(deps.send.mock.calls[0]?.[1].text).toContain("Saya bantu memeriksa situs Anda.");
    expect(await deps.store.getPending("42")).toBe("web");
  });
  it("uses callback buttons and keeps text input in the selected feature",async()=>{
    const deps=await dependencies();await deps.store.redeem(await deps.store.issue("user"),"42");
    await handleTelegramUpdate({update_id:20,callback_query:{id:"c20",from:{id:42},message:update("/menu").message,data:"feature:phishing"}},deps);
    expect(await deps.store.getPending("42")).toBe("phishing");
    const messageCall=deps.send.mock.calls.find(call=>call[0]==="sendMessage");
    expect(messageCall?.[1].text).toContain("domain");
    expect(JSON.stringify(deps.send.mock.calls)).not.toContain("web_app");
  });
  it.each(["/ai","/ai@GuardianLabBot","/menu"])("clears pending feature input with %s so the next message reaches AI",async command=>{
    const deps=await dependencies();await deps.store.redeem(await deps.store.issue("user"),"42");
    await deps.store.setPending("42","malware");
    await handleTelegramUpdate(update(command),deps);
    expect(await deps.store.getPending("42")).toBeNull();
    expect(deps.send.mock.calls[0]?.[1].text).toContain("AI Assistant siap");
    await handleTelegramUpdate(update("halo",2),deps);
    expect(deps.route).toHaveBeenCalledWith("halo");
  });
  it("opens AI chat from its dedicated callback button",async()=>{
    const deps=await dependencies();await deps.store.redeem(await deps.store.issue("user"),"42");
    await deps.store.setPending("42","web");
    await handleTelegramUpdate({update_id:20,callback_query:{id:"ai20",from:{id:42},message:update("/menu").message,data:"chat:ai"}},deps);
    expect(await deps.store.getPending("42")).toBeNull();
    expect(deps.send.mock.calls.find(call=>call[0]==="sendMessage")?.[1].text).toContain("AI Assistant siap");
  });
  it("routes /ai questions directly to Aivene even while a feature awaits input",async()=>{
    const deps=await dependencies();await deps.store.redeem(await deps.store.issue("user"),"42");
    await deps.store.setPending("42","malware");
    deps.route.mockResolvedValue({feature:null,reply:"Halo dari AI Assistant.",ai:true});
    await handleTelegramUpdate(update("/ai apa itu phishing?"),deps);
    expect(deps.route).toHaveBeenCalledWith("apa itu phishing?");
    expect(deps.send.mock.calls[0]?.[1].text).toBe("Halo dari AI Assistant.");
  });
  it("answers /ai questions without account linking",async()=>{
    const deps=await dependencies();deps.route.mockResolvedValue({feature:null,reply:"Halo dari AI Assistant.",ai:true});
    await handleTelegramUpdate(update("/ai halo"),deps);
    expect(deps.route).toHaveBeenCalledWith("halo");
    expect(deps.send.mock.calls[0]?.[1].text).toBe("Halo dari AI Assistant.");
    expect(await deps.store.get("42")).toBeNull();
  });
  it("checks concurrent revocation after the AI returns",async()=>{
    const deps=await dependencies();await deps.store.redeem(await deps.store.issue("user"),"42");
    deps.route.mockImplementation(async()=>{await deps.store.revoke("42");return {feature:"phishing",ai:true};});
    await handleTelegramUpdate(update("scan"),deps);expect(deps.send).not.toHaveBeenCalled();
  });
  it("supports logout and does not repeat a duplicate update",async()=>{
    const deps=await dependencies();await deps.store.redeem(await deps.store.issue("user"),"42");
    await handleTelegramUpdate(update("/logout"),deps);await handleTelegramUpdate(update("/logout"),deps);
    expect(await deps.store.get("42")).toBeNull();expect(deps.send).toHaveBeenCalledOnce();
  });
  it.each(["http://guardian.example","https://u:p@guardian.example","https://guardian.example/evil","https://localhost"])("rejects unsafe Web App configuration %s",url=>{
    vi.stubEnv("TELEGRAM_APP_URL",url);expect(()=>appOrigin()).toThrow();
  });
  it("generates AI chat and feature callback buttons without Web App URLs",()=>{
    vi.stubEnv("TELEGRAM_APP_URL","https://guardian.example");expect(featureKeyboard(["phishing"]).inline_keyboard).toEqual([[{text:"AI Assistant",callback_data:"chat:ai"}],[{text:"Phising & Email Detector",callback_data:"feature:phishing"}]]);
    expect(JSON.stringify(featureKeyboard())).not.toContain("web_app");
  });
});

describe("Telegram SOC command center",()=>{
  const press=(data:string,id=60)=>({update_id:id,callback_query:{id:`c${id}`,from:{id:42},message:update("/menu").message,data}});
  const linkedDeps=async()=>{const deps=await dependencies();await deps.store.redeem(await deps.store.issue("user"),"42");return deps;};
  const sent=(deps:Awaited<ReturnType<typeof dependencies>>)=>deps.send.mock.calls.filter(c=>c[0]==="sendMessage").map(c=>c[1]);
  it("opens the SOC submenu with the three read-only menus",async()=>{
    const deps=await linkedDeps();
    await handleTelegramUpdate(press("menu:soc"),deps);
    expect(sent(deps)[0].reply_markup.inline_keyboard.map((r:{callback_data:string}[])=>r[0]!.callback_data))
      .toEqual(["feature:overview","feature:briefing","feature:audit","menu"]);
  });
  it.each(["overview","briefing","audit"])("runs %s at once as the linked app user with their app role",async feature=>{
    const deps=await linkedDeps();deps.role.mockResolvedValue("admin");featureExecution.mockResolvedValue("SOC result");
    await handleTelegramUpdate(press(`feature:${feature}`),deps);
    expect(deps.role).toHaveBeenCalledWith("user");
    expect(featureExecution).toHaveBeenCalledWith(feature,"",{userId:"user",role:"admin"});
    expect(sent(deps)[0].text).toBe("SOC result");
    expect(await deps.store.getPending("42")).toBeNull();
  });
  it("runs the security scans as the linked app user too",async()=>{
    const deps=await linkedDeps();await deps.store.setPending("42","web");
    await handleTelegramUpdate(update("https://example.com"),deps);
    expect(featureExecution).toHaveBeenCalledWith("web","https://example.com",{userId:"user",role:"soc_analyst"});
  });
  it("falls back to the analyst role when the role cannot be read",async()=>{
    const deps=await linkedDeps();deps.role.mockRejectedValue(new Error("db down"));
    await handleTelegramUpdate(press("feature:audit"),deps);
    expect(featureExecution).toHaveBeenCalledWith("audit","",{userId:"user",role:"soc_analyst"});
  });
  it("runs a SOC menu the AI picked without asking for input",async()=>{
    const deps=await linkedDeps();deps.route.mockResolvedValue({feature:"overview",ai:true});featureExecution.mockResolvedValue("SOC result");
    await handleTelegramUpdate(update("bagaimana kondisi SOC hari ini?"),deps);
    expect(featureExecution).toHaveBeenCalledWith("overview","",{userId:"user",role:"soc_analyst"});
    expect(sent(deps)[0].text).toBe("AI menyarankan: Ringkasan SOC.\nSOC result");
    expect(await deps.store.getPending("42")).toBeNull();
  });
  it("asks unlinked users to log in for the SOC menu",async()=>{
    const guest=await dependencies();
    await handleTelegramUpdate(press("menu:soc"),guest);
    expect(sent(guest)[0].text).toContain("Kode login");
    expect(featureExecution).not.toHaveBeenCalled();
  });
});

describe("Telegram OSINT Identitas",()=>{
  const report=()=>({kind:"username",target:"johndoe",checkedAt:"2026-12-04T00:00:00.000Z",
    nodes:[{id:"target",label:"johndoe",kind:"target",evidence:"input",source:"Input",detail:""},
      {id:"p1",label:"GitHub",kind:"profile",evidence:"candidate",source:"Maigret",detail:"",url:"https://github.com/johndoe"},
      {id:"email-1",label:"john@mail.com",kind:"email",evidence:"input",source:"Input gabungan",detail:"<script>x</script>"}],
    edges:[{from:"target",to:"p1",label:"kandidat",evidence:"candidate"},{from:"target",to:"email-1",label:"dicari bersama",evidence:"input"},{from:"p1",to:"email-1",label:"email dipublikasikan",evidence:"published"}],
    sources:[],notices:[],searches:[],combined:{inputs:[{kind:"email",value:"john@mail.com",nodeId:"email-1"}],corroborated:["email-1"]},
    trust:{score:70,verdict:"valid",label:"Indikasi akun valid",reasons:["1 akun valid"],factors:[],coverage:1,counts:{},version:"trust-v1"}}) as never;
  it("opens OSINT Identitas straight from the main menu, and asks unlinked users to log in",async()=>{
    const deps=await dependencies();await deps.store.redeem(await deps.store.issue("user"),"42");
    await handleTelegramUpdate({update_id:30,callback_query:{id:"c30",from:{id:42},message:update("/menu").message,data:"feature:osint_identity"}},deps);
    expect(await deps.store.getPending("42")).toBe("osint_identity");
    expect(deps.send.mock.calls.find(c=>c[0]==="sendMessage")![1].text).toContain("username");
    const guest=await dependencies();
    await handleTelegramUpdate({update_id:31,callback_query:{id:"c31",from:{id:43},message:update("/menu",31,43).message,data:"feature:osint_identity"}},guest);
    expect(guest.send.mock.calls.find(c=>c[0]==="sendMessage")![1].text).toContain("Kode login");
  });
  it("runs a combined username + email + phone analysis in the background and sends summary and graph",async()=>{
    const deps=await dependencies();await deps.store.redeem(await deps.store.issue("user"),"42");
    const identity=vi.fn().mockResolvedValue(report());const document=vi.fn().mockResolvedValue(undefined);
    const full={...deps,identity,document};
    await handleTelegramUpdate({update_id:40,callback_query:{id:"c40",from:{id:42},message:update("/menu").message,data:"feature:osint_identity"}},full);
    expect(await deps.store.getPending("42")).toBe("osint_identity");
    await handleTelegramUpdate(update("johndoe, john@mail.com, +62 812 3456 7890\nKasus: SPRIN/012/XII/2026\nTujuan: verifikasi akun dalam aduan penipuan",41),full);
    expect(identity).toHaveBeenCalledWith({target:"johndoe",kind:"username",email:"john@mail.com",phone:"+62 812 3456 7890",justification:{caseRef:"SPRIN/012/XII/2026",purpose:"verifikasi akun dalam aduan penipuan"}},"user",expect.any(AbortSignal));
    await vi.waitFor(()=>expect(document).toHaveBeenCalled());
    const texts=deps.send.mock.calls.map(c=>c[1].text).join("\n");
    expect(texts).toContain("Analisis dimulai");expect(texts).toContain("Indikasi akun valid (skor 70/100)");
    expect(texts).toContain("john@mail.com: terhubung ke target");
    const [chat,filename,html]=document.mock.calls[0]!;
    expect(chat).toBe(42);expect(filename).toMatch(/\.html$/);expect(html).toContain("<svg");
    expect(html).not.toContain("<script>");expect(html).toContain("stroke-dasharray");
    expect(featureExecution).not.toHaveBeenCalledWith("osint_identity",expect.anything());
  });
  it("rejects invalid identity input without starting a job and keeps the feature selected",async()=>{
    const deps=await dependencies();await deps.store.redeem(await deps.store.issue("user"),"42");
    const identity=vi.fn();await deps.store.setPending("42","osint_identity");
    await handleTelegramUpdate(update("john@a.com, jane@b.com",50),{...deps,identity});
    expect(identity).not.toHaveBeenCalled();expect(await deps.store.getPending("42")).toBe("osint_identity");
    expect(deps.send.mock.calls[0]![1].text).toContain("Hanya satu email");
  });
});

describe("Telegram landing-page modules: buttons, files and photos",()=>{
  const press=(data:string,id=70)=>({update_id:id,callback_query:{id:`c${id}`,from:{id:42},message:update("/menu").message,data}});
  const photo=(id=80)=>({update_id:id,message:{message_id:id,from:{id:42},chat:{id:42,type:"private"},photo:[{file_id:"small",file_size:900,width:90,height:90},{file_id:"large",file_size:90000,width:1280,height:1280}]}});
  const documentMessage=(file_name:string,file_size=2000,mime_type?:string,id=90)=>({update_id:id,message:{message_id:id,from:{id:42},chat:{id:42,type:"private"},document:{file_id:"doc-1",file_name,file_size,...(mime_type?{mime_type}:{})}}});
  const linkedDeps=async()=>{
    const deps=await dependencies();await deps.store.redeem(await deps.store.issue("user"),"42");
    return {...deps,download:vi.fn().mockResolvedValue(new Uint8Array([1,2,3])),decodeQr:vi.fn().mockResolvedValue(["https://s.id/promo"])};
  };
  const sent=(deps:{send:ReturnType<typeof vi.fn>})=>deps.send.mock.calls.filter(c=>c[0]==="sendMessage").map(c=>c[1]);

  it("answers the SS7 button with an in-development notice and does not wait for input",async()=>{
    const deps=await linkedDeps();
    await handleTelegramUpdate(press("feature:ss7"),deps);
    expect(sent(deps)[0].text).toContain("dalam pengembangan");
    expect(await deps.store.getPending("42")).toBeNull();
    expect(featureExecution).not.toHaveBeenCalled();
  });
  it("answers an AI request for SS7 the same way",async()=>{
    const deps=await linkedDeps();deps.route.mockResolvedValue({feature:"ss7",reply:"SS7 belum tersedia.",ai:true});
    await handleTelegramUpdate(update("scan ss7 nomor saya"),deps);
    expect(sent(deps)[0].text).toContain("dalam pengembangan");
    expect(await deps.store.getPending("42")).toBeNull();
  });
  it.each(["feature:osint","menu:osint","feature:unknown"])("treats the old button %s as stale instead of reading the bot's message",async data=>{
    const deps=await linkedDeps();
    await handleTelegramUpdate(press(data),deps);
    expect(sent(deps)[0].text).toContain("menu lama");
    expect(sent(deps)[0].reply_markup.inline_keyboard).toHaveLength(10);
    expect(deps.route).not.toHaveBeenCalled();expect(featureExecution).not.toHaveBeenCalled();
  });
  it.each(["phishing","qr","breach","hardening","malware","web"])("asks for the %s input with the module's own prompt",async feature=>{
    const deps=await linkedDeps();
    await handleTelegramUpdate(press(`feature:${feature}`),deps);
    expect(await deps.store.getPending("42")).toBe(feature);
    expect(sent(deps)[0].text.length).toBeGreaterThan(40);
  });
  it("decodes a QR photo for the QR module as the linked user and disables link previews",async()=>{
    const deps=await linkedDeps();await deps.store.setPending("42","qr");
    await handleTelegramUpdate(photo(),deps);
    expect(deps.download).toHaveBeenCalledWith("large",expect.any(Number));
    expect(qrExecution).toHaveBeenCalledWith(["https://s.id/promo"],{userId:"user",role:"soc_analyst"});
    expect(sent(deps)[0]).toMatchObject({text:"QR result",link_preview_options:{is_disabled:true}});
    expect(await deps.store.getPending("42")).toBeNull();
  });
  it("reads a photo sent without choosing a module as a QR code",async()=>{
    const deps=await linkedDeps();
    await handleTelegramUpdate(photo(81),deps);
    expect(qrExecution).toHaveBeenCalledOnce();
  });
  it("says so when no QR code is found in the picture",async()=>{
    const deps=await linkedDeps();deps.decodeQr.mockResolvedValue([]);
    await handleTelegramUpdate(photo(82),deps);
    expect(sent(deps)[0].text).toContain("Tidak ada kode QR");
    expect(qrExecution).not.toHaveBeenCalled();
  });
  it("analyses an .eml file as a phishing email, even without choosing the module",async()=>{
    const deps=await linkedDeps();deps.download.mockResolvedValue(new TextEncoder().encode("From: a@b.com\nSubject: OTP\n\nKirim kode OTP Anda"));
    await handleTelegramUpdate(documentMessage("tagihan.eml"),deps);
    expect(featureExecution).toHaveBeenCalledWith("phishing","From: a@b.com\nSubject: OTP\n\nKirim kode OTP Anda",{userId:"user",role:"soc_analyst"});
  });
  it("reads a UTF-16 Windows policy export for OS Hardening",async()=>{
    const deps=await linkedDeps();await deps.store.setPending("42","hardening");
    const body="[System Access]\r\nMinimumPasswordLength = 0\r\n";
    const bytes=new Uint8Array([0xff,0xfe,...Array.from(body).flatMap(c=>[c.charCodeAt(0),0])]);
    deps.download.mockResolvedValue(bytes);
    await handleTelegramUpdate(documentMessage("secpol.inf"),deps);
    expect(featureExecution).toHaveBeenCalledWith("hardening",body,{userId:"user",role:"soc_analyst"});
  });
  it("refuses binary content in a text module",async()=>{
    const deps=await linkedDeps();await deps.store.setPending("42","hardening");deps.download.mockResolvedValue(new Uint8Array([0x4d,0x5a,0,0,0x90]));
    await handleTelegramUpdate(documentMessage("config.txt"),deps);
    expect(sent(deps)[0].text).toContain("belum dapat dibaca");
    expect(featureExecution).not.toHaveBeenCalled();
  });
  it("never downloads files for Malware & File Scan and keeps waiting for a hash",async()=>{
    const deps=await linkedDeps();await deps.store.setPending("42","malware");
    await handleTelegramUpdate(documentMessage("invoice.exe",50000,"application/x-msdownload"),deps);
    expect(deps.download).not.toHaveBeenCalled();
    expect(sent(deps)[0].text).toContain("SHA-256");
    expect(await deps.store.getPending("42")).toBe("malware");
  });
  it("rejects an oversized file before downloading it",async()=>{
    const deps=await linkedDeps();await deps.store.setPending("42","phishing");
    await handleTelegramUpdate(documentMessage("besar.eml",500_000),deps);
    expect(deps.download).not.toHaveBeenCalled();
    expect(sent(deps)[0].text).toContain("terlalu besar");
  });
  it("asks which module a file is for when it cannot tell",async()=>{
    const deps=await linkedDeps();
    await handleTelegramUpdate(documentMessage("catatan.txt"),deps);
    expect(deps.download).not.toHaveBeenCalled();
    expect(sent(deps)[0].reply_markup.inline_keyboard.map((r:{callback_data:string}[])=>r[0]!.callback_data)).toEqual(["chat:ai","feature:phishing","feature:qr","feature:hardening"]);
  });
  it("asks unlinked users to log in before reading a photo",async()=>{
    const guest={...await dependencies(),download:vi.fn(),decodeQr:vi.fn()};
    await handleTelegramUpdate(photo(83),guest);
    expect(sent(guest)[0].text).toContain("Kode login");
    expect(guest.download).not.toHaveBeenCalled();expect(guest.route).not.toHaveBeenCalled();
  });
  it("accepts a long pasted email for Phising but keeps the AI limit elsewhere",async()=>{
    const deps=await linkedDeps();const email="From: a@b.com\n"+"isi ".repeat(800);
    await deps.store.setPending("42","phishing");
    await handleTelegramUpdate(update(email,95),deps);
    expect(featureExecution).toHaveBeenCalledWith("phishing",email.trim(),{userId:"user",role:"soc_analyst"});
    await handleTelegramUpdate(update(email,96),deps);
    expect(deps.route).not.toHaveBeenCalled();
    expect(sent(deps).at(-1).text).toContain("maksimal 1500");
  });
});
