'use strict';
const assert=require('assert/strict'),fs=require('fs'),X=require('../xlsx.min'),EX=require('../equipment-excel'),I=require('../equipment-import'),E=require('../equipment-core'),catalog=require('../backend/equipment-catalog');
let passed=0,serial=0;const pass=s=>{passed++;console.log('PASS '+s);},id=()=> 'excel-'+(++serial);
function book(rows){const sheet=X.utils.aoa_to_sheet([['','测试店-设备清单'],['','设备名称','','','','','数量','成本单价（元）','含税单价（元）','含税合计（元）','采购类型','','','成本合计（元）'],...rows.map(r=>['',r.name||'厨师机','','','','',r.qty??1,r.unit??999,r.quote??2230,r.quoteTotal??2230,'集采','','',r.cost??1970])]);return {SheetNames:['Sheet2'],Sheets:{Sheet2:sheet}};}
function parse(b){return EX.read(X.write(b,{type:'array',bookType:'xlsx'}),X);}
function apply(p,items=catalog,selected=[]){return I.applySelection(items,I.match(p,items),{},selected,id).items;}
let b=book([{qty:3,cost:100.01,unit:98765}]),p=parse(b),a=apply(p),target=a.find(t=>t.name==='厨师机');
assert.equal(target.costPrice,33.34);assert.equal(E.totals(E.normalize(a)).cost,100.01);assert.equal(target.quotePrice,2230);
const f={};E.apply(f,a);assert.equal(f.initCost.设备费用,100.01);assert.equal(E.sheet([{_finance:f}]).rows.find(r=>r[2]==='厨师机')[6],100.01);
assert(!JSON.stringify(E.project(a,false,true)).includes('costBasis'));assert(!JSON.stringify(E.project(a,false,true)).includes('costPrice'));pass('成本只采用 N 合计，无法均分到分也准确保存、导出，成本权限过滤完整');
target.quantity=2;assert.equal(E.costAmount(target),6667);target.costPrice=12;assert.throws(()=>E.normalize(a),/不一致/);delete target.costBasis;assert.equal(E.totals(a).cost,24);pass('改数量按原成本比例计算，改单价后可切换为手动计价');
b=book([{qty:1,cost:12},{name:'隐藏设备',qty:8,cost:80},{name:'零数量',qty:0},{name:'空数量',qty:''},{name:'水池',qty:'参施工图'}]);b.Sheets.Sheet2['!rows']=[];b.Sheets.Sheet2['!rows'][3]={hidden:true};p=parse(b);assert.deepEqual(p.rows.map(r=>r.name),['厨师机','水池']);assert.equal(p.rows[1].quantity,null);pass('只读取可见正数量行，排除隐藏、零和空白，参施工图不猜数量');
b=book([{name:'自采设备',cost:0,unit:''},{cost:0,unit:0}]);b.Sheets.Sheet2.N3={t:'n',v:0,f:'G3*H3'};b.Sheets.Sheet2.N4={t:'n',v:0,f:'G4*H4'};p=parse(b);assert.equal(p.rows[0].costTotalCents,null);assert.equal(p.rows[1].costTotalCents,0);
let report=I.match(p,catalog);assert.equal(report.matched.length,1);assert.equal(report.unmatched.length,1);a=I.applySelection(catalog,report,{},[0],id).items;assert.equal(a.at(-1).costPrice,'');assert.throws(()=>E.normalize(a),/补充成本/);pass('空成本公式的零不当免费设备；明确填写的零成本允许，缺失成本需补齐');
for(const cell of [{t:'e',v:7},{t:'n',f:'G3*H3'}]){b=book([{}]);b.Sheets.Sheet2.N3=cell;assert.equal(EX.parseWorkbook(b,X).rows[0].costTotalCents,null);}
pass('公式错误或无缓存结果不回退 H 列或模板成本');
p=parse(book([{name:'收银系统',qty:2,cost:100.01,quoteTotal:5190}]));a=apply(p);assert.equal(a[3].quantity,2);assert.equal(a[4].quantity,2);assert.equal(E.costAmount(a[3])+E.costAmount(a[4]),10001);assert.equal(E.totals(a).cost,100.01);pass('收银系统按套数拆分，成本按原比例分配且合计不丢分');
const previous=E.copy(catalog);previous[13].quantity=7;p=parse(book([{}]));a=apply(p,previous);assert.equal(a[13].quantity,0);assert.deepEqual(apply(p,a),a);assert.equal(previous[13].quantity,7);pass('完整 Excel 清零未购设备，重复导入不累加，预览不修改原数据');
b=book([{cost:0,unit:''}]);b.Sheets.Sheet2.N3={t:'n',v:0,f:'G3*H3'};report=I.match(parse(b),catalog);assert.equal(report.matched.length,0);assert(I.canSelect(report.unmatched[0],catalog));a=I.applySelection(catalog,report,{},[0],id).items;assert.equal(a.length,14);assert.equal(a[11].costPrice,'');assert.equal(a[11].quantity,1);pass('已有设备缺成本也进入待处理，勾选不会重复新增或偷用模板成本');
b=book([{}]);b.Sheets.Sheet2.N2.v='成本单价';assert.throws(()=>parse(b),/N 列/);b=book([{}]);b.SheetNames.push('Sheet3');b.Sheets.Sheet3=b.Sheets.Sheet2;assert.throws(()=>parse(b),/多份/);assert.throws(()=>EX.read(new Uint8Array([1,2,3]),X),/不是有效/);pass('错误列头、多份清单和无效文件明确提示');
if(process.env.EQUIPMENT_XLSX){
 const bytes=new Uint8Array(fs.readFileSync(process.env.EQUIPMENT_XLSX));assert(bytes.length>20*1024*1024);p=EX.read(bytes,X);report=I.match(p,catalog);
 assert.equal(p.rows.length,38);assert.equal(p.rows.filter(r=>r.quantity>0).length,37);assert.equal(p.costSumCents,3162710);assert.equal(p.sumCents,3976300);assert.equal(report.matched.length,12);assert.equal(report.unmatched.length,26);assert.equal(p.rows.filter(r=>r.costMissing&&r.quantity>0).length,19);
 const selected=report.unmatched.filter(r=>r.costTotalCents!==null&&r.quantity>0).map(r=>r.index);assert.equal(selected.length,6);
 a=I.applySelection(catalog,report,Object.fromEntries(report.differences.map(r=>[r.index,'file'])),selected,id).items;assert.deepEqual(E.totals(E.normalize(a)),{cost:31627.1,quote:39763});assert.equal(a.find(t=>t.name==='厨师机').costPrice,1970);
 assert.equal(a.filter(t=>t.quantity>0).length,19);assert.deepEqual(apply(p,a),a);assert.equal(a.find(t=>t.name==='收银机').costPrice,1600);assert.equal(a.find(t=>t.name==='收银配件').costPrice,609.6);
 pass('实际约 30 MB 崇明清单：37 项有数量、19 项缺成本；六项勾选后成本 31627.10、报价 39763.00，重导不重复');
}
console.log('SUCCESS '+passed+' checks');
