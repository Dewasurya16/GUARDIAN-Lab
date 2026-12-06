import { afterEach,beforeEach,describe,expect,it,vi } from "vitest";
import { routeTelegramMessage,TELEGRAM_AI_MODEL } from "@/lib/telegram/ai";

const fetchMock=vi.fn();
beforeEach(()=>{
  vi.stubEnv("AI_AIVENE","test-aivene-key");
  vi.stubEnv("BASE_URL_AIVENE","https://api.aivene.com/v1");
  vi.stubGlobal("fetch",fetchMock);
});
afterEach(()=>{vi.unstubAllEnvs();vi.unstubAllGlobals();});
function completion(content:unknown){
  return Response.json({id:"test",created:1,model:TELEGRAM_AI_MODEL,object:"chat.completion",
    choices:[{index:0,message:{role:"assistant",content:JSON.stringify(content)},finish_reason:"stop"}],
    usage:{prompt_tokens:1,completion_tokens:2,total_tokens:3}});
}
describe("Telegram Aivene chatbot",()=>{
  it("uses the configured Aivene key, HTTPS endpoint and exact requested model for conversations",async()=>{
    fetchMock.mockResolvedValueOnce(completion({feature:null,reply:"Halo! Saya GuardianLabBot."}));
    expect(await routeTelegramMessage("halo")).toEqual({feature:null,reply:"Halo! Saya GuardianLabBot.",ai:true});
    expect(fetchMock).toHaveBeenCalledOnce();
    const [url,options]=fetchMock.mock.calls[0]!;
    expect(String(url)).toBe("https://api.aivene.com/v1/chat/completions");
    expect(new Headers(options.headers).get("authorization")).toBe("Bearer test-aivene-key");
    expect(options.redirect).toBe("error");
    const body=JSON.parse(options.body);
    expect(body.model).toBe("hosted/deepseek-v4.1-flash-1017");
    const last=body.messages.at(-1); expect(last.role).toBe("user");
    expect(last.content).toMatch(/<<<USER-[0-9a-f]{24}>>>\nhalo\n<<<END-USER-[0-9a-f]{24}>>>/); expect(last.content).toContain("DATA TIDAK TEPERCAYA");
    expect(body.messages[0].content).toContain("GuardianLabBot");
    expect(options.signal).toBeInstanceOf(AbortSignal);
  });
  it("supports model-selected security features with a conversational reply",async()=>{
    fetchMock.mockResolvedValueOnce(completion({feature:"web",reply:"Saya bantu memeriksa situs Anda."}));
    expect(await routeTelegramMessage("periksa situs saya")).toEqual({feature:"web",reply:"Saya bantu memeriksa situs Anda.",ai:true});
  });
  it("falls back to menu matching without retries or exposing provider errors",async()=>{
    fetchMock.mockResolvedValueOnce(Response.json({error:{message:"private provider detail",type:"rate_limit_error"}},{status:429}));
    const output=await routeTelegramMessage("periksa file malware");
    expect(output.feature).toBe("malware");expect(output.ai).toBe(false);
    expect(output.reply).toContain("sementara tidak tersedia");
    expect(JSON.stringify(output)).not.toContain("private provider detail");
    expect(fetchMock).toHaveBeenCalledOnce();
  });
  it("lets the model pick a SOC menu",async()=>{
    fetchMock.mockResolvedValueOnce(completion({feature:"audit",reply:"Saya tampilkan log audit terbaru."}));
    expect(await routeTelegramMessage("siapa saja yang login kemarin?")).toMatchObject({feature:"audit",ai:true});
  });
  it.each([["lihat log audit terbaru","audit"],
    ["ringkasan SOC hari ini","overview"],["audit konfigurasi ssh server","hardening"],["periksa file malware","malware"],
    ["cek qris di warung ini","qr"],["scan kode QR parkir","qr"],["apakah domain instansi kami bocor?","breach"],["cek kebocoran data pegawai","breach"],
    ["cek domain bca-login.xyz","phishing"],["email ini minta OTP, phising?","phishing"],["cari username johndoe","osint_identity"],["osint akun ini","osint_identity"],
    ["scan ss7 operator","ss7"],["cek header situs kami","web"]])("falls back to the %s menu by keyword",async(text,feature)=>{
    fetchMock.mockResolvedValueOnce(Response.json({error:{message:"busy"}},{status:429}));
    expect(await routeTelegramMessage(text)).toMatchObject({feature,ai:false});
  });
  it("rejects unsupported AI output instead of running an arbitrary feature",async()=>{
    fetchMock.mockResolvedValueOnce(completion({feature:"delete-account",reply:"done"}));
    expect(await routeTelegramMessage("halo")).toMatchObject({feature:null,ai:false});
    // The incidents and approvals menus were removed; a model that still names them must not route there.
    for (const removed of ["incidents","approvals"]) {
      fetchMock.mockResolvedValueOnce(completion({feature:removed,reply:"Saya tampilkan."}));
      expect((await routeTelegramMessage("ada insiden apa saja?")).feature).not.toBe(removed);
    }
  });
  it("keeps menu access available without an Aivene key",async()=>{
    vi.stubEnv("AI_AIVENE","");
    expect(await routeTelegramMessage("halo")).toMatchObject({feature:null,ai:false});
    expect(fetchMock).not.toHaveBeenCalled();
  });
  it.each(["http://api.aivene.com/v1","https://user:pass@api.aivene.com/v1","https://api.aivene.com/v1?token=bad"])("rejects unsafe provider URL %s",async url=>{
    vi.stubEnv("BASE_URL_AIVENE",url);
    expect(await routeTelegramMessage("halo")).toMatchObject({feature:null,ai:false});
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
