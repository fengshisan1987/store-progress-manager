'use strict';
// Both business stores share a lock. A durable redo journal makes their linked
// updates recoverable as one operation, including after a process interruption.
const fs=require('fs'),path=require('path'),crypto=require('crypto');
const active=new Map(),copy=x=>JSON.parse(JSON.stringify(x));
function fail(message){const e=Error(message);e.status=503;return e;}
function atomic(file,bytes){
  const tmp=file+'.tmp-'+crypto.randomUUID();let fd;
  try{fd=fs.openSync(tmp,'wx',0o600);fs.writeFileSync(fd,bytes);fs.fsyncSync(fd);fs.closeSync(fd);fd=undefined;fs.renameSync(tmp,file);const dir=fs.openSync(path.dirname(file),'r');try{fs.fsyncSync(dir);}finally{fs.closeSync(dir);}}
  finally{if(fd!==undefined)fs.closeSync(fd);if(fs.existsSync(tmp))fs.unlinkSync(tmp);}
}
module.exports=function(file){
  file=path.resolve(file);const dir=path.dirname(file),lock=path.join(dir,'.business-data.lock'),journal=path.join(dir,'.business-data-journal.json');
  function acquire(){
    for(let attempt=0;attempt<2;attempt++){
      try{const fd=fs.openSync(lock,'wx',0o600);fs.writeFileSync(fd,JSON.stringify({pid:process.pid}));fs.fsyncSync(fd);return fd;}
      catch(e){if(e.code!=='EEXIST')throw e;let owner;try{owner=JSON.parse(fs.readFileSync(lock,'utf8'));}catch(_){throw fail('数据正在保存，请稍后重试');}
        if(!Number.isInteger(owner.pid)||owner.pid<1)throw fail('数据保存锁需要维护人员核对');
        try{process.kill(owner.pid,0);throw fail('其他人正在保存，请稍后重试');}catch(probe){if(probe.code!=='ESRCH')throw probe;}
        fs.unlinkSync(lock);
      }
    }
    throw fail('数据正在保存，请稍后重试');
  }
  function recover(){
    if(!fs.existsSync(journal))return;
    const j=JSON.parse(fs.readFileSync(journal,'utf8'));
    if(j.version!==1||!Array.isArray(j.files)||j.files.length!==2||new Set(j.files.map(x=>x.name)).size!==2)throw fail('关联保存日志需要维护人员核对');
    for(const entry of j.files){if(!['data.json','independent-data.json'].includes(entry.name)||typeof entry.content!=='string'||crypto.createHash('sha256').update(entry.content).digest('hex')!==entry.sha)throw fail('关联保存日志校验失败');JSON.parse(entry.content);}
    for(const entry of j.files)atomic(path.join(dir,entry.name),entry.content);
    fs.unlinkSync(journal);const fd=fs.openSync(dir,'r');try{fs.fsyncSync(fd);}finally{fs.closeSync(fd);}
  }
  function run(fn){
    if(active.has(dir))return fn();
    const fd=acquire();
    try{
      recover();const tx={cache:new Map(),dirty:new Set()};active.set(dir,tx);
      const result=fn();if(result&&typeof result.then==='function')throw Error('Business data transactions must be synchronous');
      const files=[...tx.dirty].map(name=>({name:path.basename(name),file:name,content:JSON.stringify(tx.cache.get(name))}));
      if(files.length>1){
        if(files.length!==2||files.some(x=>!['data.json','independent-data.json'].includes(x.name)))throw Error('Unexpected multi-file transaction');
        atomic(journal,JSON.stringify({version:1,files:files.map(({name,content})=>({name,content,sha:crypto.createHash('sha256').update(content).digest('hex')}))}));
        recover();
      }else if(files.length)atomic(files[0].file,files[0].content);
      return result;
    }finally{active.delete(dir);fs.closeSync(fd);fs.unlinkSync(lock);}
  }
  function read(){return run(()=>{const tx=active.get(dir);if(!tx.cache.has(file))tx.cache.set(file,JSON.parse(fs.readFileSync(file,'utf8')));return copy(tx.cache.get(file));});}
  function write(data){return run(()=>{const tx=active.get(dir);tx.cache.set(file,copy(data));tx.dirty.add(file);});}
  return {run,read,write};
};
