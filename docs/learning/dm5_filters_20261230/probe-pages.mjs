// Determine real end pages. Official Count is capped at 10000 for broad queries.
import https from 'node:https';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const dir = path.dirname(fileURLToPath(import.meta.url));
const base = {action:'getclasscomics',pagesize:70,tagid:0,areaid:0,status:0,usergroup:0,pay:-1,char:'',sort:10};
const ua='Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/119.0.0.0 Safari/537.36';
function post(params){return new Promise((resolve,reject)=>{const body=new URLSearchParams(params).toString();const req=https.request({host:'www.dm5.com',method:'POST',path:`/dm5.ashx?d=${Date.now()}`,headers:{'User-Agent':ua,'Referer':'https://www.dm5.com/manhua-list/','X-Requested-With':'XMLHttpRequest','Content-Type':'application/x-www-form-urlencoded; charset=UTF-8','Content-Length':Buffer.byteLength(body)},timeout:20000},res=>{const chunks=[];res.on('data',c=>chunks.push(c));res.on('end',()=>{const text=Buffer.concat(chunks).toString('utf8');try{resolve({status:res.statusCode,...JSON.parse(text)});}catch(e){reject(new Error(`HTTP ${res.statusCode}: ${text.slice(0,100)}`));}});});req.on('timeout',()=>req.destroy(new Error('timeout')));req.on('error',reject);req.end(body);});}
const log=[];async function get(label,page,patch={}){const r=await post({...base,...patch,pageindex:page});const items=Array.isArray(r.UpdateComicItems)?r.UpdateComicItems:[];const row={label,page,status:r.status,count:r.Count,len:items.length,first:items[0]?.Title,last:items.at(-1)?.Title,ids:items.length?`${items[0].ID}..${items.at(-1).ID}`:''};log.push(row);console.log(JSON.stringify(row));return row;}
// Probe known filtered endpoint and several high pages for default.
for(const p of [48,49])await get('tag1',p,{tagid:1});
for(const p of [500,1000,2000,5000,10000,20000,50000])await get('default',p);
// Read-only exploratory extras: does API accept named sentinels for "all"?
for(const [label,patch] of [['pay=all',{pay:'all'}],['pay=blank',{pay:''}],['pay=omitted',{pay:undefined}],['char=all',{char:'all'}],['char=omitted',{char:undefined}]]){const params={...base,...patch};for(const k of Object.keys(params))if(params[k]===undefined)delete params[k];const r=await post(params);console.log(JSON.stringify({label,count:r.Count,len:r.UpdateComicItems?.length,first:r.UpdateComicItems?.[0]?.Title}));}
fs.writeFileSync(path.join(dir,'evidence','pages-probe.json'),JSON.stringify(log,null,2));
