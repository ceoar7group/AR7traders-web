import assert from 'node:assert/strict';
import {generateKeyPairSync} from 'node:crypto';
import {generateEditorialDraft,safeDraftSeo,keywordIdeas} from '../api/_seo-content.js';
import {handleSeoWorkflow} from '../api/_seo-workflows.js';
import handler from '../api/site-content.js';
import {mkdtempSync,mkdirSync,writeFileSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {execFileSync} from 'node:child_process';
const facts='2026-10-09: Staff confirmed the export document pack contains the commercial invoice and Japanese export certificate. Destination requirements must be confirmed with the buyer’s broker before purchase.';
const input={topic:'Checking vehicle export documents',facts,kind:'news',sources:['https://ar7traders.com/howbuy']};
// 2026-10-11: the default provider is Gemini (free tier). With no key the
// failure must name the free-tier variable and the state, and it must NOT fall
// back to a paid provider — an error is cheaper than a bill.
await assert.rejects(generateEditorialDraft(input,{env:{}}),err=>{
  assert.match(err.message,/GEMINI_API_KEY/);assert.equal(err.status,503);assert.equal(err.state,'no-key');
  assert.doesNotMatch(err.message,/OPENAI_API_KEY/);return true;
});
// OPENAI_API_KEY alone must not be used: the paid provider is opt-in only.
await assert.rejects(generateEditorialDraft(input,{env:{OPENAI_API_KEY:'test-key'}}),err=>{
  assert.match(err.message,/GEMINI_API_KEY/);assert.doesNotMatch(err.message,/OPENAI_API_KEY/);return true;
});
// SEO_AI_PROVIDER=none is honoured as an explicit switch-off.
await assert.rejects(generateEditorialDraft(input,{env:{GEMINI_API_KEY:'k',SEO_AI_PROVIDER:'none'}}),/GEMINI_API_KEY/);
await assert.rejects(generateEditorialDraft({...input,sources:[]},{env:{}}),/News needs/);
await assert.rejects(generateEditorialDraft({...input,sources:['file:///secret']},{env:{}}),/HTTPS/);
await assert.rejects(generateEditorialDraft({...input,facts:'too short'},{env:{}}),/verified facts/);
let providerCalls=0;
const result=await generateEditorialDraft(input,{env:{OPENAI_API_KEY:'test-key',SEO_AI_PROVIDER:'openai'},fetch:async(url,opts)=>{
  providerCalls++;
  assert.equal(url,'https://api.openai.com/v1/chat/completions');
  assert.equal(opts.redirect,'error'); assert.ok(opts.signal);
  const body=JSON.parse(opts.body);assert.equal(body.response_format.type,'json_object');
  assert.match(body.messages[0].content,/ONLY supplied verified facts/);
  return {ok:true,json:async()=>({choices:[{finish_reason:'stop',message:{content:JSON.stringify({title:input.topic,excerpt:facts,body:facts+'\n\n'+facts})}}]})};
}});
assert.equal(providerCalls,1);assert.equal(result.published,false);assert.equal(result.saved,false);
assert.equal(result.reviewRequired,true);assert.match(result.body,/EDITOR REVIEW/);assert.match(result.body,/https:\/\/ar7traders.com\/howbuy/);
assert.ok(result.desc.length<=165);
await assert.rejects(generateEditorialDraft(input,{env:{OPENAI_API_KEY:'test',SEO_AI_PROVIDER:'openai'},fetch:async()=>({ok:false,status:429})}),/HTTP 429/);
await assert.rejects(generateEditorialDraft(input,{env:{OPENAI_API_KEY:'test',SEO_AI_PROVIDER:'openai'},fetch:async()=>({ok:true,json:async()=>({choices:[{message:{content:'oops'}}]})})}),/invalid draft JSON/);
// The Gemini path is the default and is exercised end to end against a stubbed
// endpoint: the request shape, the model asked for, and review-only output.
{
  let geminiCalls=0;let seenUrl='';let seenBody=null;let seenKey='';
  const gemini=await generateEditorialDraft(input,{env:{GEMINI_API_KEY:'test-gemini-key'},fetch:async(url,opts)=>{
    geminiCalls++;seenUrl=url;seenBody=JSON.parse(opts.body);seenKey=opts.headers['x-goog-api-key'];
    return {ok:true,json:async()=>({candidates:[{finishReason:'STOP',content:{parts:[{text:JSON.stringify({title:input.topic,excerpt:facts,body:facts+'\n\n'+facts})}]}}],usageMetadata:{promptTokenCount:900,candidatesTokenCount:300,totalTokenCount:1200}})};
  }});
  assert.equal(geminiCalls,1);
  assert.match(seenUrl,/generativelanguage\.googleapis\.com\/v1beta\/models\/[^:]+:generateContent$/);
  assert.match(seenUrl,/gemini-3\.8-flash/);
  assert.equal(seenKey,'test-gemini-key');
  assert.equal(seenBody.generationConfig.responseMimeType,'application/json');
  assert.equal(gemini.provider,'gemini');assert.equal(gemini.published,false);assert.equal(gemini.saved,false);
  assert.equal(gemini.reviewRequired,true);assert.match(gemini.body,/EDITOR REVIEW/);
  assert.equal(gemini.usage.totalTokens,1200);
}
assert.ok(keywordIdeas().length>=20);assert.ok(keywordIdeas().every(r=>r.volume===null));
// 2026-12-12: the idea list must cover all three catalogues, and must never
// pitch the left-hand-drive China cars to a market that drives on the left.
{
  const ideas=keywordIdeas();
  const targets=new Set(ideas.map(i=>i.target));
  assert.ok(targets.has('/left-hand-drive'),'the SEO queue has work for the China cars catalogue');
  assert.ok([...targets].some(t=>t.startsWith('/machinery')),'and for the machinery catalogue');
  assert.ok([...targets].some(t=>t.startsWith('/destinations/')),'and for the Japan car import guides');
  const lhdMarkets=ideas.filter(i=>i.target==='/left-hand-drive'&&/^import left-hand-drive cars from China to /.test(i.query))
    .map(i=>i.query.split(' to ').pop());
  assert.ok(lhdMarkets.length>=4,`the China cars queue names left-hand-drive markets (${lhdMarkets.join(', ')})`);
  for(const rhd of ['Kenya','Pakistan','Tanzania','United Kingdom','Australia','Ireland'])
    assert.ok(!lhdMarkets.includes(rhd),`${rhd} drives on the left, so no LHD pitch targets it`);
}
assert.ok(safeDraftSeo({body:facts.repeat(8)}).desc.length<=165);
const res=()=>({statusCode:0,body:null,status(n){this.statusCode=n;return this},setHeader(){return this},end(v){this.body=JSON.parse(v)}});
let r=res();await handleSeoWorkflow({method:'POST',body:{}},r,'keywords',{injected:{env:{}}});
assert.equal(r.statusCode,200);assert.equal(r.body.source,'catalogue-only');assert.equal(r.body.opportunities.length,0);
r=res();await handler({method:'POST',headers:{},query:{seo:'generate'},body:input},r,{db:{},getUser:async()=>({profile:{role:'viewer'}}),permsFor:async()=>({'site.write':false})});
assert.equal(r.statusCode,403,'generation must remain permission gated');
const {privateKey} = generateKeyPairSync('rsa',{modulusLength:2048});
const providerEnv={GSC_SITE_URL:'sc-domain:ar7traders.com',GOOGLE_SERVICE_ACCOUNT_JSON:JSON.stringify({client_email:'test@example.com',private_key:privateKey.export({type:'pkcs8',format:'pem'})})};
r=res();await handleSeoWorkflow({method:'POST',body:{}},r,'keywords',{injected:{env:providerEnv,now:Date.parse('2026-10-10'),fetch:async(url,opts)=>{
  if(url.includes('oauth2')) return {ok:true,json:async()=>({access_token:'test-token'})};
  assert.match(url,/searchAnalytics\/query$/);
  assert.equal(JSON.parse(opts.body).endDate,'2026-10-07');
  return {ok:true,json:async()=>({rows:[{keys:['import car kenya','https://ar7traders.com/destinations/kenya'],clicks:4,impressions:80,ctr:0.05,position:7}]})};
}}});
assert.equal(r.body.source,'search-console');assert.equal(r.body.opportunities[0].impressions,80);
assert.equal(r.body.opportunities[0].position,7);
// Repair is repeatable and preserves exclusions, existing URLs and timestamps.
const temp=mkdtempSync(join(tmpdir(),'ar7-seo-repair-'));
try {
  mkdirSync(join(temp,'public'));writeFileSync(join(temp,'public/robots.txt'),'User-agent: *\nDisallow: /crm\n');
  writeFileSync(join(temp,'public/sitemap.xml'),'<urlset><url><loc>https://ar7traders.com/</loc><lastmod>2026-01-01</lastmod></url></urlset>');
  writeFileSync(join(temp,'vercel.json'),JSON.stringify({rewrites:[{source:'/news(/.*)?',destination:'/index.html'}]}));
  const script=resolve('scripts/repair-crawl.mjs');execFileSync(process.execPath,[script],{cwd:temp});
  const first=readFileSync(join(temp,'public/sitemap.xml'),'utf8');
  execFileSync(process.execPath,[script],{cwd:temp});
  assert.equal(readFileSync(join(temp,'public/sitemap.xml'),'utf8'),first);
  assert.match(first,/<lastmod>2026-01-01<\/lastmod>/);
  const robots=readFileSync(join(temp,'public/robots.txt'),'utf8');assert.match(robots,/Disallow: \/crm/);
  assert.equal((robots.match(/^Sitemap:/gm)||[]).length,4);
} finally {rmSync(temp,{recursive:true,force:true});}
console.log('SEO automation: provider contracts, validation, review-only content, permission checks, keyword provenance and idempotent crawl repairs passed.');
