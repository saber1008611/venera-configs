// DM5 official dm5.ashx filter/sort probe. Direct HTTPS, no proxy.
import https from 'node:https';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const dir = path.dirname(fileURLToPath(import.meta.url));
const evidence = path.join(dir, 'evidence');
const defaults = { action:'getclasscomics', pagesize:70, pageindex:1, tagid:0, areaid:0, status:0, usergroup:0, pay:-1, char:'', sort:10, iscopyright:0 };
const ua = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/119.0.0.0 Safari/537.36';
function post(params, host='www.dm5.com') {
  return new Promise((resolve,reject)=>{
    const body = new URLSearchParams(params).toString();
    const req=https.request({host,method:'POST',path:`/dm5.ashx?d=${Date.now()}`,headers:{'User-Agent':ua,'Referer':`https://${host}/manhua-list/`,'X-Requested-With':'XMLHttpRequest','Content-Type':'application/x-www-form-urlencoded; charset=UTF-8','Accept':'application/json, text/javascript, */*; q=0.01','Content-Length':Buffer.byteLength(body)},timeout:20000},res=>{
      const chunks=[];res.on('data',c=>chunks.push(c));res.on('end',()=>{const text=Buffer.concat(chunks).toString('utf8');let json;try{json=JSON.parse(text);}catch(e){return reject(new Error(`non-JSON HTTP ${res.statusCode}: ${text.slice(0,160)}`));}resolve({status:res.statusCode,json,text});});
    });
    req.on('timeout',()=>req.destroy(new Error('timeout')));req.on('error',reject);req.end(body);
  });
}
const short = (r) => ({ count:r.json.Count, len:r.json.UpdateComicItems?.length, ids:r.json.UpdateComicItems?.slice(0,5).map(x=>x.ID), titles:r.json.UpdateComicItems?.slice(0,3).map(x=>x.Title), digest:crypto.createHash('sha256').update(r.text).digest('hex').slice(0,16) });
const tests=[];
for(const [name,patch] of [
 ['default',{}],['omit-all',{tagid:undefined,areaid:undefined,status:undefined,usergroup:undefined,pay:undefined,char:undefined}],
 ['tags',null],['areas',null],['groups',null],['statuses',null],['pay',null],['chars',null],['sorts',null]
]) tests.push([name,patch]);

const groups = {
 tags:[1,2,4,8,12,14,15,17,20,25,26,30,31,33,34,36,37,40].map(n=>['tag'+n,{tagid:n}]),
 areas:[35,36,37,52].map(n=>['area'+n,{areaid:n}]),
 groups:[1,2,3].map(n=>['group'+n,{usergroup:n}]),
 statuses:[['st1',{status:1}],['st2',{status:2}]],
 pay:[['pay-1',{pay:-1}],['pay0',{pay:0}],['pay1',{pay:1}],['pay2',{pay:2}]],
 chars:'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789'.split('').map(c=>['char'+c,{char:c}]),
 sorts:[10,2,18].map(n=>['sort'+n,{sort:n}]),
};
const results={started:new Date().toISOString(),defaults,groups:{},tests:{}};
let queue=[];
for(const [name,patch] of tests){if(patch)queue.push([name,patch]);}
for(const [group,list] of Object.entries(groups)){results.groups[group]={};for(const [name,patch] of list)queue.push([group+'.'+name,patch]);}
// Additional checks for combinations and pagination.
queue.push(['combo-all',{tagid:31,areaid:36,usergroup:1,status:1,pay:0,char:'H',sort:2}]);
queue.push(['combo-pay-all-omitted',{pay:undefined}]);
queue.push(['combo-default-no-sort',{sort:undefined}]);
queue.push(['combo-default-no-pagesize',{pagesize:undefined}]);
for(const page of [1,2,143,144])queue.push(['page'+page,{pageindex:page}]);
for(const page of [1,2,3])queue.push(['filtered-page'+page,{tagid:1,sort:2,pageindex:page}]);

let cursor=0;
async function worker(){while(cursor<queue.length){const [name,patch]=queue[cursor++];const params={...defaults,...patch};for(const k of Object.keys(params))if(params[k]===undefined)delete params[k];try{const r=await post(params);const s=short(r);results.tests[name]={params,...s};if(['page143','page144','filtered-page3'].includes(name))fs.writeFileSync(path.join(evidence,'probe-'+name+'.json'),r.text);if(['sort10','sort2','sort18'].includes(name))fs.writeFileSync(path.join(evidence,'probe-'+name+'.json'),r.text);console.log(name,JSON.stringify({count:s.count,len:s.len,titles:s.titles}));}catch(e){results.tests[name]={params,error:String(e)};console.log(name,'ERROR',String(e));}}}
await Promise.all([0,1,2].map(worker));
results.finished=new Date().toISOString();
fs.writeFileSync(path.join(evidence,'probe-summary.json'),JSON.stringify(results,null,2));
