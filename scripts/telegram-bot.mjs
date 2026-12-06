// Node 22+: npm run telegram:poll | npm run telegram:simulate | npm run telegram:webhook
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
function localWebhookUrl() {
  const local = new URL(process.env.TELEGRAM_LOCAL_URL || 'http://127.0.0.1:3001');
  if (!['127.0.0.1', 'localhost', '[::1]'].includes(local.hostname) ||
      !['http:', 'https:'].includes(local.protocol) || local.username || local.password) {
    throw new Error('TELEGRAM_LOCAL_URL must point to the loopback server.');
  }
  return new URL('/api/telegram/webhook', local);
}

async function simulateWebhook(url) {
  const probe = (webhookSecret) => fetch(url, {
    method: 'POST',
    headers: webhookSecret
      ? { 'Content-Type': 'application/json', 'X-Telegram-Bot-Api-Secret-Token': webhookSecret }
      : { 'Content-Type': 'application/json' },
    // Malformed JSON stops the handler before any bot update can run.
    body: '{',
    signal: AbortSignal.timeout(20000),
    redirect: 'error',
  });

  const anonymous = await probe();
  const anonymousBody = await anonymous.json().catch(() => null);
  if (anonymous.status !== 401 || anonymousBody?.error !== 'Unauthorized') {
    console.error(`Webhook ${url.href} did not return the expected unauthenticated response (HTTP ${anonymous.status}). Check the deployment and reverse proxy.`);
    return false;
  }

  const authenticated = await probe(secret);
  const authenticatedBody = await authenticated.json().catch(() => null);
  if (authenticated.status === 401) {
    console.error(`Webhook ${url.href} rejected the secret (HTTP 401). Check TELEGRAM_WEBHOOK_SECRET and header forwarding on the server.`);
    return false;
  }
  if (authenticated.status !== 400 || authenticatedBody?.error !== 'Invalid JSON') {
    console.error(`Webhook ${url.href} did not return the expected authenticated response (HTTP ${authenticated.status}). Check the deployed route.`);
    return false;
  }

  console.log(`Webhook simulation passed: ${url.href}. No Telegram update was processed.`);
  return true;
}

async function activateWebhook(url) {
  const registered = await api('setWebhook', {
    url: url.href,
    secret_token: secret,
    allowed_updates: ['message', 'callback_query'],
    max_connections: 1,
    drop_pending_updates: false,
  });
  const info = registered === true ? await api('getWebhookInfo') : null;
  if (info?.url !== url.href) {
    console.error('Telegram did not confirm the expected webhook URL. Check the bot before retrying.');
    return false;
  }
  console.log(`Telegram webhook verified: ${url.href}. Pending updates: ${info.pending_update_count}.`);
  return true;
}

async function main(){
  if(!secret||!/^[A-Za-z0-9_-]{32,256}$/.test(secret))throw new Error('Configure TELEGRAM_WEBHOOK_SECRET (32+ URL-safe characters).');
  const origin=new URL(process.env.TELEGRAM_APP_URL||'');
  if(origin.protocol!=='https:'||origin.pathname!=='/'||origin.username||origin.password||origin.search||origin.hash||['localhost','127.0.0.1','[::1]'].includes(origin.hostname))throw new Error('TELEGRAM_APP_URL must be a public HTTPS origin.');
  const webhookUrl = new URL('/api/telegram/webhook', origin);
  const registrationRequested = mode === 'webhook' || (mode === 'setup' && process.argv[3] === 'webhook');
  if (mode === 'simulate' || registrationRequested) {
    const localSimulation = mode === 'simulate' && process.argv[3] === '--local';
    if (localSimulation) console.log(`Public webhook: ${webhookUrl.href}. Testing the loopback receiver only.`);
    if (!await simulateWebhook(localSimulation ? localWebhookUrl() : webhookUrl)) {
      process.exitCode = 1;
      return;
    }
    if (mode === 'simulate') return;
  }
  if(!token||!/^\d+:[A-Za-z0-9_-]+$/.test(token))throw new Error('Configure TELEGRAM_BOT_TOKEN.');
  if (mode === 'webhook') {
    if (!await activateWebhook(webhookUrl)) process.exitCode = 1;
    return;
  }
  const me=await api('getMe');
  if(mode==='setup'){
    await api('setMyName',{name:'GuardianLabBot'});
    await api('setMyDescription',{description:'AI Assistant langsung tanpa login. Fitur pemeriksaan keamanan GUARDIAN Lab tersedia setelah akun aplikasi terhubung.'});
    await api('setMyCommands',{commands:[{command:'start',description:'Mulai chat AI tanpa login'},{command:'login',description:'Hubungkan akun untuk fitur keamanan'},{command:'ai',description:'Chat dengan AI Assistant tanpa login'},{command:'menu',description:'Buka menu chatbot'},{command:'help',description:'Panduan penggunaan'},{command:'logout',description:'Putuskan sesi fitur keamanan'}]});
    // Keep default menu as commands: feature buttons are sent only after authentication.
    await api('setChatMenuButton',{menu_button:{type:'commands'}});
    if (registrationRequested && !await activateWebhook(webhookUrl)) {
      process.exitCode = 1;
      return;
    }
    console.log(`GuardianLabBot configured. Actual username: @${me.username}.`);return;
  }
  if(mode!=='poll')throw new Error('Use setup, simulate, webhook or poll');
  const info=await api('getWebhookInfo');
  if(info.url)throw new Error('Webhook is active. Disable it deliberately before starting polling; this runner will not overwrite it.');
  const receiverUrl = localWebhookUrl();
  await mkdir(directory,{recursive:true,mode:0o700});
  const offsetFile=path.join(directory,'offset.json');let offset=0;
  try{offset=JSON.parse(await readFile(offsetFile,'utf8')).offset;if(!Number.isSafeInteger(offset)||offset<0)throw new Error('Invalid offset');}catch(error){if(error.code!=='ENOENT')throw error;}
  console.log(`GuardianLabBot polling as @${me.username}. Ctrl+C to stop. Run only one poller.`);
  while(true){
    try{
      const updates=await api('getUpdates',{offset,timeout:25,limit:10,allowed_updates:['message','callback_query']});
      for(const update of updates){
        const response=await fetch(receiverUrl,{method:'POST',headers:{'Content-Type':'application/json','X-Telegram-Bot-Api-Secret-Token':secret},body:JSON.stringify(update),signal:AbortSignal.timeout(60000),redirect:'error'});
        if(!response.ok)throw new Error('Local application is not ready');
        offset=update.update_id+1;
        await writeFile(offsetFile+'.tmp',JSON.stringify({offset}),{mode:0o600});await rename(offsetFile+'.tmp',offsetFile);
      }
    }catch{console.error('Bot temporarily unavailable; retrying in 5 seconds.');await new Promise(r=>setTimeout(r,5000));}
  }
}
main().catch(()=>{console.error('Bot could not start. Check configuration, public HTTPS URL, token and webhook/polling mode. Secrets are not logged.');process.exitCode=1;});
