// Find final non-empty page for DM5 API responses whose Count is capped at 10000.
import https from 'node:https';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const dir=path.dirname(fileURLToPath(import.meta.url));
const base={action:'getclasscomics',pagesize:70,tagid:0,areaid:0,status:0,usergroup:0,pay:-1,char:'',sort:10};
const ua='Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/119.0.0.0 Safari/537.36';
function post(params){return new Promise((resolve,reject)=>{const body=new URLSearchParams(params).toString();const req=https.request({host:'www.dm5.com',method:'POST',path:`/dm5.ashx?d=${Date.now()}`,headers:{'User-Agent':ua,'Referer':'https://www.dm5.com/manhua-list/','X-Requested-With':'XMLHttpRequest','Content-Type':'application/x-www-form-urlencoded; charset=UTF-8','Content-Length':Buffer.byteLength(body)},timeout:20000},res=>{const chunks=[];res.on('data',c=>chunks.push(c));res.on('end',()=>{const text=Buffer.concat(chunks).toString('utf8');try{resolve({status:res.statusCode,...JSON.parse(text)});}catch(e){reject(new Error(`HTTP ${res.statusCode}: ${text.slice(0,100)}`));}});});req.on('timeout',()=>req.destroy(new Error('timeout')));req.on('error',reject);req.end(body);});}
const log=[];async function get(label,page,patch={}){const r=await post({...base,...patch,pageindex:page});const items=Array.isArray(r.UpdateComicItems)?r.UpdateComicItems:[];const row={label,page,status:r.status,count:r.Count,len:items.length,first:items[0]?.Title,last:items.at(-1)?.Title};log.push(row);console.log(JSON.stringify(row));return row;}
async function lastPage(label,patch={}){let lo=1,hi=64;while((await get(label+' bound',hi,patch)).len>0){lo=hi;hi*=2;if(hi>1000000)throw new Error('too many pages');}while(lo+1<hi){const mid=Math.floor((lo+hi)/2);if((await get(label,mid,patch)).len>0)lo=mid;else hi=mid;}const end=await get(label+' final',lo,patch);const firstEmpty=await get(label+' empty',hi,patch);return {lo,hi,total:(lo-1)*70+end.len};}
const out={};
out.default=await lastPage('default');
out.sort2=await lastPage('sort2',{sort:2});
out.sort18=await lastPage('sort18',{sort:18});
out.group1=await lastPage('group1',{usergroup:1});
out.status1=await lastPage('status1',{status:1});
out.pay0=await lastPage('pay0',{pay:0});
out.tag1=await lastPage('tag1',{tagid:1});
out.tag14=await lastPage('tag14',{tagid:14});
out.area36=await lastPage('area36',{areaid:36});
// Page-size clamping check.
for(const size of [21,69,70,71,100,200]){const r=await post({...base,pagesize:size,pageindex:1});console.log(JSON.stringify({pagesize:size,count:r.Count,len:r.UpdateComicItems?.length}));}
fs.writeFileSync(path.join(dir,'evidence','bounds.json'),JSON.stringify({out,log},null,2));
