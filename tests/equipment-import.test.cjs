'use strict';
const assert=require('assert/strict'),fs=require('fs'),path=require('path'),{pathToFileURL}=require('url');
const I=require('../equipment-import'),E=require('../equipment-core'),PDF=require('../equipment-pdf'),catalog=require('../backend/equipment-catalog');
let passed=0;const pass=s=>{passed++;console.log('PASS '+s);};
const row=(name,quantityText,amountText='')=>({name,quantityText,quantity:I.quantity(quantityText),amountText,amountCents:I.money(amountText),page:1,purchase:'集采'});
const parsed=rows=>({rows,pages:1,warnings:[],documentName:'测试店',totalCents:null});
(async()=>{
  let report=I.match(parsed([row('收银系统','2','5190'),row('监控摄像头（含接入费用）','6','1290'),row('厨师机','1','2050')]),catalog);
  assert.equal(report.matched.length,3);assert.equal(report.targetCount,4);assert.equal(report.differences.length,1);assert.equal(report.differences[0].name,'厨师机');
  const after=I.apply(catalog,report);assert.equal(after[3].quantity,2);assert.equal(after[4].quantity,2);assert.equal(after[7].quantity,6);assert.equal(after[11].quotePrice,2230);assert.equal(after[11].costPrice,2120);assert.equal(catalog[3].quantity,0);pass('收银系统按套数拆分，摄像头按数量列导入，价差只提示不改价');
  assert.deepEqual(I.apply(after,report),after);const existing=E.copy(catalog);existing[13].quantity=3;assert.equal(I.apply(existing,report)[13].quantity,3);pass('重复导入替换数量，不累加；未匹配设备已有数量保持不变');
  const simple=I.match(parsed([row('收银系统','2','5190'),row('厨师机','1','2050'),row('交换机','1','55'),row('电视屏幕','3')]),catalog);
  const defaults=I.applySelection(catalog,simple);assert.equal(defaults.items.length,14);assert.equal(defaults.items[3].quantity,2);assert.equal(defaults.items[4].quantity,2);assert.equal(defaults.items[11].quantity,1);assert.equal(defaults.items[11].quotePrice,2230);
  let serial=0;const picked=I.applySelection(catalog,simple,{1:'file'},[2,3],()=> 'new-'+(++serial));assert.equal(picked.added,2);assert.equal(picked.items[11].quotePrice,2050);assert.equal(picked.items[11].costPrice,2120);assert.equal(picked.items[14].quantity,1);assert.equal(picked.items[14].quotePrice,55);assert.equal(picked.items[14].costPrice,'');assert.equal(picked.items[14].supplier,'');assert.equal(picked.items[15].quotePrice,'');assert.equal(catalog[11].quotePrice,2230);
  const again=I.match(simple,picked.items);assert.equal(again.unmatched.length,0);assert.equal(I.applySelection(picked.items,again).items.length,16);assert.throws(()=>I.applySelection(picked.items,simple,{},[2],()=> 'duplicate'),/已存在/);pass('仅价差选择报价、数量始终采用清单；新设备需勾选，缺失价格保持空白且重复导入不新增');
  const bundle=I.match(parsed([row('收银系统','2','5000')]),catalog),bundleItems=I.applySelection(catalog,bundle,{0:'file'}).items;assert.equal(bundleItems[3].quantity,2);assert.equal(bundleItems[4].quantity,2);assert.equal(E.cents(bundleItems[3].quotePrice)+E.cents(bundleItems[4].quotePrice),250000);assert.equal(bundleItems[3].costPrice,catalog[3].costPrice);pass('整套清单价格按现有报价比例分配，整套合计精确一致，成本不变');
  for(const value of ['','参施工图','-1','1.5','Infinity','1000001'])assert.equal(I.quantity(value),null);for(const value of ['1','1.0','１套','1 台'])assert.equal(I.quantity(value),1);
  report=I.match(parsed([row('水池','参施工图'),row('交换机','1','55'),row('厨师机','1.5','2050')]),catalog);assert.equal(report.matched.length,0);assert.equal(report.unmatched.length,3);assert(report.unmatched[0].reason.includes('整数'));pass('未知设备、非数字数量、小数或超限数量单独列出，绝不猜测为零或一');
  report=I.match(parsed([row('收银系统','1'),row('收银机','1'),row('组合烤箱炉','1'),row('组合烤箱炉','2')]),catalog);assert.equal(report.matched.length,0);assert.equal(report.unmatched.length,4);
  report=I.match(parsed([row('收银系统','1')]),catalog.filter(t=>t.name!=='收银配件'));assert.equal(report.matched.length,0);
  const duplicate=E.copy(catalog);duplicate.push({...catalog[0],id:'another'});assert.equal(I.match(parsed([row('组合烤箱炉','1')]),duplicate).matched.length,0);pass('整套和单品重叠、重复设备、模板同名或缺少配件均提示人工确认');
  assert.throws(()=>I.parsePages([{width:600,height:800,items:[]}]),/没有可读取文字/);assert.throws(()=>I.parsePages([{width:600,height:800,items:[{text:'not a table',x:0,y:10,h:8,w:20}]}]),/未能识别/);
  assert(I.csv({unmatched:[{...row('=1+1','2'),reason:'未知'}]}).includes("'=1+1"));pass('扫描页及不支持表格给出明确错误，导出未匹配项防止公式执行');
  await assert.rejects(PDF.read(new Uint8Array([1,2,3]),{}),/不是有效的 PDF/);await assert.rejects(PDF.read(new Uint8Array(21*1024*1024),{}),/20 MB/);pass('无效文件和超过大小限制的文件拒绝读取');
  const input=process.env.EQUIPMENT_PDF;
  if(input){
    const runtime='/Users/fengshisan/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules';
    const canvas=require(path.join(runtime,'@napi-rs/canvas'));Object.assign(globalThis,{DOMMatrix:canvas.DOMMatrix,ImageData:canvas.ImageData,Path2D:canvas.Path2D});
    const pdfjs=await import(pathToFileURL(path.resolve(__dirname,'../vendor/pdfjs/pdf.min.mjs')));pdfjs.GlobalWorkerOptions.workerSrc=pathToFileURL(path.resolve(__dirname,'../vendor/pdfjs/pdf.worker.min.mjs')).href;
    const result=await PDF.read(new Uint8Array(fs.readFileSync(input)),pdfjs,{cMapUrl:path.resolve(__dirname,'../vendor/pdfjs/cmaps')+'/'});
    assert.equal(result.pages,3);assert.equal(result.rows.length,38);assert.equal(result.documentName,'崇明新河店');assert.equal(result.totalCents,3976300);assert.equal(result.sumCents,3976300);assert.deepEqual(result.warnings,[]);
    report=I.match(result,catalog);assert.equal(report.matched.length,12);assert.equal(report.targetCount,13);assert.equal(report.unmatched.length,26);assert.equal(report.differences.length,1);assert.equal(report.differences[0].name,'厨师机');
    const imported=I.apply(catalog,report);assert.deepEqual(imported.map(t=>t.quantity),[1,2,1,1,1,1,1,6,1,2,1,1,1,0]);assert.deepEqual(E.totals(imported),{cost:29372.1,quote:36970});pass('实际三页 PDF 使用随应用分发的解析器读取，38 行完整识别及 13 个数量、总额准确');
    const out=process.env.EQUIPMENT_REPORT;if(out)fs.writeFileSync(out,JSON.stringify(report,null,2));
  }
  console.log('SUCCESS '+passed+' checks');
})().catch(e=>{console.error(e.stack);process.exitCode=1;});
