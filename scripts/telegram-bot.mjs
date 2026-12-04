// Node 22+: npm run telegram:poll | npm run telegram:setup -- webhook
import { loadEnvFile } from 'node:process';
import { mkdir,readFile,writeFile,rename } from 'node:fs/promises';
import path from 'node:path';
try { loadEnvFile('.env.local'); } catch(error) { if(error.code!=='ENOENT')throw error; }
const token=process.env.TELEGRAM_BOT_TOKEN;
const secret=process.env.TELEGRAM_WEBHOOK_SECRET;
const mode=process.argv[2]||'poll';
const directory=path.join(process.cwd(),'.data','telegram');
async function api(method,body={}){
  try{
    const response=await fetch(`https://api.telegram.org/bot${token}/${method}`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),signal:AbortSignal.timeout(40000),redirect:'error'});
    const data=await response.json();if(!response.ok||!data.ok)throw new Error();return data.result;
  }catch{throw new Error('Telegram API request failed. Check token, connection, webhook mode and permissions.');}
}
async function main(){
  if(!token||!/^\d+:[A-Za-z0-9_-]+$/.test(token)||!secret||!/^[A-Za-z0-9_-]{32,256}$/.test(secret))throw new Error('Configure TELEGRAM_BOT_TOKEN and TELEGRAM_WEBHOOK_SECRET (32+ URL-safe characters).');
  const origin=new URL(process.env.TELEGRAM_APP_URL||'');
  if(origin.protocol!=='https:'||origin.pathname!=='/'||origin.username||origin.password||origin.search||origin.hash||['localhost','127.0.0.1'].includes(origin.hostname))throw new Error('TELEGRAM_APP_URL must be a public HTTPS origin.');
  const me=await api('getMe');
  if(mode==='setup'){
    await api('setMyName',{name:'GuardianLabBot'});
    await api('setMyDescription',{description:'AI Assistant langsung tanpa login. Fitur pemeriksaan keamanan GUARDIAN Lab tersedia setelah akun aplikasi terhubung.'});
    await api('setMyCommands',{commands:[{command:'start',description:'Mulai chat AI tanpa login'},{command:'login',description:'Hubungkan akun untuk fitur keamanan'},{command:'ai',description:'Chat dengan AI Assistant tanpa login'},{command:'menu',description:'Buka menu chatbot'},{command:'help',description:'Panduan penggunaan'},{command:'logout',description:'Putuskan sesi fitur keamanan'}]});
    // Keep default menu as commands: feature buttons are sent only after authentication.
    await api('setChatMenuButton',{menu_button:{type:'commands'}});
    if(process.argv[3]==='webhook')await api('setWebhook',{url:origin.origin+'/api/telegram/webhook',secret_token:secret,allowed_updates:['message','callback_query'],max_connections:1});
    console.log(`GuardianLabBot configured. Actual username: @${me.username}.`);return;
  }
  if(mode!=='poll')throw new Error('Use setup or poll');
  const info=await api('getWebhookInfo');
  if(info.url)throw new Error('Webhook is active. Disable it deliberately before starting polling; this runner will not overwrite it.');
  const local=new URL(process.env.TELEGRAM_LOCAL_URL||'http://127.0.0.1:3001');
  if(!['127.0.0.1','localhost','[::1]'].includes(local.hostname)||!['http:','https:'].includes(local.protocol)||local.username||local.password)throw new Error('Polling receiver must be localhost.');
  await mkdir(directory,{recursive:true,mode:0o700});
  const offsetFile=path.join(directory,'offset.json');let offset=0;
  try{offset=JSON.parse(await readFile(offsetFile,'utf8')).offset;if(!Number.isSafeInteger(offset)||offset<0)throw new Error('Invalid offset');}catch(error){if(error.code!=='ENOENT')throw error;}
  console.log(`GuardianLabBot polling as @${me.username}. Ctrl+C to stop. Run only one poller.`);
  while(true){
    try{
      const updates=await api('getUpdates',{offset,timeout:25,limit:10,allowed_updates:['message','callback_query']});
      for(const update of updates){
        const response=await fetch(new URL('/api/telegram/webhook',local),{method:'POST',headers:{'Content-Type':'application/json','X-Telegram-Bot-Api-Secret-Token':secret},body:JSON.stringify(update),signal:AbortSignal.timeout(60000),redirect:'error'});
        if(!response.ok)throw new Error('Local application is not ready');
        offset=update.update_id+1;
        await writeFile(offsetFile+'.tmp',JSON.stringify({offset}),{mode:0o600});await rename(offsetFile+'.tmp',offsetFile);
      }
    }catch{console.error('Bot temporarily unavailable; retrying in 5 seconds.');await new Promise(r=>setTimeout(r,5000));}
  }
}
main().catch(()=>{console.error('Bot could not start. Check configuration, public HTTPS URL, token and webhook/polling mode. Secrets are not logged.');process.exitCode=1;});
