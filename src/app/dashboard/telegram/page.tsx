"use client";
import { useState, type FormEvent } from "react";

async function call(method:"POST"|"DELETE",body?:object){
  const response=await fetch("/api/telegram/link",{method,...(body?{headers:{"Content-Type":"application/json"},body:JSON.stringify(body)}:{})});
  const data=await response.json();
  if(!response.ok)throw new Error(data.error??"Tidak dapat menghubungkan bot.");
  return data;
}

export default function TelegramPage(){
  const [code,setCode]=useState("");const [message,setMessage]=useState("");const [busy,setBusy]=useState(false);
  const [pairCode,setPairCode]=useState("");const [pending,setPending]=useState<{telegramName:string}|null>(null);
  async function run(task:()=>Promise<void>){setBusy(true);setMessage("");try{await task();}catch(error){setMessage(error instanceof Error?error.message:"Tidak dapat menghubungkan bot.");}finally{setBusy(false);}}
  const issue=()=>run(async()=>{setCode("");const data=await call("POST");setCode(data.code);});
  const revoke=()=>run(async()=>{setCode("");setPending(null);await call("DELETE");setMessage("Semua sesi bot dan kode akun Anda telah dicabut.");});
  const preview=(event:FormEvent)=>{event.preventDefault();run(async()=>{const data=await call("POST",{action:"preview",code:pairCode});setPending({telegramName:data.telegramName});});};
  const confirm=()=>run(async()=>{const data=await call("POST",{action:"confirm",code:pairCode});setPending(null);setPairCode("");setMessage(`Terhubung ke ${data.telegramName}. Bot telah mengirim konfirmasi; kirim /menu di Telegram.`);});
  return <section className="mx-auto max-w-2xl space-y-5 rounded-2xl border border-slate-700 bg-slate-950 p-6 text-slate-100">
    <h1 className="text-2xl font-bold">GuardianLabBot</h1>
    <p>AI Assistant dapat digunakan langsung di Telegram tanpa login. Hubungkan akun aplikasi hanya untuk menggunakan fitur pemeriksaan keamanan.</p>

    <div className="space-y-3 rounded-xl border border-teal-700 p-4">
      <h2 className="text-lg font-semibold">Masukkan kode dari bot</h2>
      <p className="text-sm text-slate-300">Kirim <code>/login</code> ke bot di Telegram. Bot membalas kode 8 karakter (mis. ABCD-EFGH) yang berlaku 5 menit. Cara ini bekerja dengan website lokal.</p>
      {!pending ? <form onSubmit={preview} className="flex flex-wrap gap-2">
        <label className="sr-only" htmlFor="pair-code">Kode dari bot</label>
        <input id="pair-code" value={pairCode} onChange={e=>setPairCode(e.target.value.toUpperCase())} maxLength={9} autoComplete="off" spellCheck={false} placeholder="ABCD-EFGH" className="min-h-11 w-40 rounded border border-slate-600 bg-slate-900 px-3 font-mono tracking-widest" />
        <button disabled={busy||pairCode.replace(/[\s-]/g,"").length!==8} className="min-h-11 rounded bg-teal-400 px-4 font-semibold text-slate-950 disabled:opacity-50">Periksa kode</button>
      </form> : <div className="space-y-3 rounded border border-amber-500/60 bg-amber-500/5 p-3">
        <p>Kode ini diminta oleh akun Telegram <strong>{pending.telegramName}</strong>.</p>
        <p className="text-sm text-amber-200">Hubungkan hanya jika itu akun Telegram Anda sendiri. Jika seseorang memberi Anda kode ini, jangan dilanjutkan: mereka akan mendapat akses fitur atas nama akun Anda.</p>
        <div className="flex flex-wrap gap-2">
          <button disabled={busy} onClick={confirm} className="min-h-11 rounded bg-teal-400 px-4 font-semibold text-slate-950 disabled:opacity-50">Hubungkan akun ini</button>
          <button disabled={busy} onClick={()=>{setPending(null);setPairCode("");}} className="min-h-11 rounded border border-slate-500 px-4">Batal</button>
        </div>
      </div>}
    </div>

    <details className="rounded-xl border border-slate-700 p-4">
      <summary className="cursor-pointer font-semibold">Alternatif: buat kode di aplikasi (perlu alamat HTTPS publik)</summary>
      <div className="mt-3 space-y-3">
        <button disabled={busy} onClick={issue} className="rounded bg-slate-200 px-4 py-3 font-semibold text-slate-950 disabled:opacity-50">Buat kode login bot</button>
        {code&&<div className="space-y-3 rounded border border-teal-700 p-4"><p>Kirim perintah berikut hanya ke bot yang dikonfigurasi administrator:</p><code className="block break-all select-all">/login {code}</code><p>Kode berlaku 10 menit dan hanya sekali pakai. Jangan bagikan kode ini.</p></div>}
      </div>
    </details>

    <p role="status" aria-live="polite">{message}</p>
    <button data-assistant="off" disabled={busy} onClick={revoke} className="block rounded border border-rose-500 px-4 py-3 disabled:opacity-50">Putuskan semua sesi Telegram saya</button>
  </section>;
}
