'use strict';
const assert=require('assert/strict'),crypto=require('crypto'),E=require('../equipment-core'),C=require('../sync-core'),P=require('../permissions-core'),I=require('../equipment-import');
module.exports=async({api,pass,page,owner,editor,quoteOnly})=>{
 const save=(cookie,before,after)=>api('data',cookie,{protocol:2,requestId:crypto.randomUUID(),baseRevision:before._sync.revision,changes:C.diff(before,after)});
 let before=(await api('data',owner)).data,after=C.clone(before);Object.assign(after.stores[0]._finance,{firstPay:{设备费用:1000},secondPay:{设备费用:500},commissionAmount:{设备费用:17}});assert.equal((await save(owner,before,after)).status,200);
 const p=await page(owner);p.c.openFinanceEdit(0);await p.c.EquipmentUI.open(0);assert(p.document.querySelector('.eq-dialog').textContent.includes('首次结算支付金额'));assert(p.document.querySelector('.eq-legacy-payment'));
 const original=JSON.stringify(p.c.STORES[0]);p.set('catalog-1','firstPay',100);p.set('catalog-1','secondPay',50);p.button('取消').onclick();assert.equal(JSON.stringify(p.c.STORES[0]),original);
 await p.c.EquipmentUI.open(0);p.set('catalog-1','firstPay',100);p.set('catalog-1','secondPay',50);p.button('确认并回填').onclick();let f=p.c.getStoreFinance(0);assert.equal(f.firstPay.设备费用,1100);assert.equal(f.secondPay.设备费用,550);assert.equal(f._equipmentFirstPay.unassigned,1000);assert.equal(f._equipmentSecondPay.unassigned,500);
 assert(p.document.querySelector('[data-row="firstPay"][data-col="设备费用"]').hasAttribute('readonly'));assert(!p.document.querySelector('[data-row="commissionAmount"][data-col="设备费用"]').hasAttribute('readonly'));assert(p.button('录入设备增减项明细','#financeEditBd'));
 await p.c.EquipmentUI.open(0,false,'change');p.set('catalog-1','quantity',1);p.set('catalog-1','costPrice',100);p.set('catalog-1','quotePrice',200);p.set('catalog-1','firstPay',20);p.set('catalog-1','secondPay',30);p.set('catalog-2','quantity',-1);p.set('catalog-2','costPrice',10);p.set('catalog-2','quotePrice',15);assert(p.document.querySelector('.eq-summary').textContent.includes('增减项成本合计：¥90.00'));assert(p.document.querySelector('.eq-summary').textContent.includes('未支付金额合计：¥40.00'));
 p.button('确认并回填').onclick();f=p.c.getStoreFinance(0);assert.equal(f.changeCost.设备费用,90);assert.equal(f.changeQuote.设备费用,185);assert.equal(f.firstPay.设备费用,1120);assert.equal(f.secondPay.设备费用,580);assert.equal(f.commissionAmount.设备费用,17);assert.equal(p.c.calcFinanceValue(0,'unpaid','设备费用').toFixed(2),(f.initCost.设备费用+90-17-1120-580).toFixed(2));assert(p.document.querySelector('[data-row="changeCost"][data-col="设备费用"]').hasAttribute('readonly'));
 await p.c.saveFinanceData(0);assert(!p.c.EquipmentUI.isEditing());before=(await api('data',owner)).data;assert.equal(before.stores[0]._finance._equipmentChanges[1].quantity,-1);assert.equal(before.stores[0]._finance.firstPay.设备费用,1120);
 pass('实际弹窗三列付款、增减项正负数量、两部分付款汇总、佣金扣减及保存均准确，取消不改数据');
 p.c.openFinanceEdit(0);await p.c.EquipmentUI.open(0);assert.equal(p.document.querySelector('[data-item-id="catalog-1"] [data-field=firstPay]').value,'100');const legacy=p.document.querySelector('[aria-label="首次结算支付金额 待分配历史金额"]');legacy.value='900';legacy.oninput();p.set('catalog-1','firstPay',200);p.button('确认并回填').onclick();assert.equal(p.c.getStoreFinance(0).firstPay.设备费用,1120);await p.c.saveFinanceData(0);
 pass('历史汇总付款保留，可逐步分配到设备且不重复计数，保存重开金额完整');
 const g=P.empty();g.modules.finance={actions:['view','edit','export'],fields:{'store.门店':1,'firstPay.设备费用':2,'secondPay.设备费用':1,'unpaid.设备费用':1}};
 const rev=(await api('permissions',owner)).data.revision;assert.equal((await api('permissions',owner,{action:'accountSave',create:true,username:'payment-only',password:'test-only-123',permissions:g,revision:rev})).status,200);const pay=(await api('auth/login',null,{username:'payment-only',password:'test-only-123'})).cookie;
 const payData=(await api('data',pay)).data;assert(!JSON.stringify(payData).includes('costPrice'));assert(!JSON.stringify(payData).includes('quotePrice'));assert(!JSON.stringify(payData).includes('costBasis'));
 const pp=await page(pay);pp.c.openFinanceEdit(0);await pp.c.EquipmentUI.open(0);assert(!pp.document.querySelector('[data-field=costPrice]'));assert(!pp.document.querySelector('[data-field=quotePrice]'));assert(!pp.document.querySelector('[data-field=secondPay]'));assert(!pp.button('导入设备清单'));
 const unpaidBefore=Number(pp.document.querySelector('[data-item-id="catalog-1"] td:last-child').textContent);pp.set('catalog-1','firstPay',250);assert.equal(Number(pp.document.querySelector('[data-item-id="catalog-1"] td:last-child').textContent),unpaidBefore-50);pp.button('确认并回填').onclick();const saveButton=pp.button('保存','.pm-dialog');await saveButton.onclick();assert(!pp.document.querySelector('.pm-error')?.textContent);
 before=(await api('data',owner)).data;assert.equal(before.stores[0]._finance._equipmentFirstPay['init:catalog-1'],250);assert.equal(before.stores[0]._finance.firstPay.设备费用,1170);assert.equal(before.stores[0]._finance._equipmentSecondPay['init:catalog-1'],50);
 pass('仅付款权限可登记对应付款、实时更新余额，成本报价隐藏且只读后续款不能编辑');
 for(const [cookie,mutate,status] of [
   [quoteOnly,f=>{f._equipmentFirstPay={};},403],
   [pay,f=>{f._equipmentSecondPay['init:catalog-1']=999;},403],
   [pay,f=>{f._equipmentItems[0].quantity=999;},403],
   [pay,f=>{f._equipmentFirstPay['init:missing']=100;},400],
   [pay,f=>{f._equipmentFirstPay['init:catalog-1']=-1;},400],
   [pay,f=>{delete f._equipmentFirstPay;},400]
 ]){const b=(await api('data',cookie)).data,a=C.clone(b);mutate(a.stores[0]._finance);const r=await save(cookie,b,a);assert.equal(r.status,status,JSON.stringify(r.data));}
 before=(await api('data',owner)).data;after=C.clone(before);after.stores[0]._finance.firstPay.设备费用=999999;assert.equal((await save(owner,before,after)).status,200);assert.equal((await api('data',owner)).data.stores[0]._finance.firstPay.设备费用,1170);
 pass('后台拒绝越权付款、伪造设备、负付款和移除付款账目；汇总不能绕开明细篡改');
 before=(await api('data',owner)).data;after=C.clone(before);const f2=after.stores[0]._finance,paid=JSON.stringify([f2._equipmentFirstPay,f2._equipmentSecondPay]);const parsed={sourceKind:'xlsx',fullList:true,rows:[{name:f2._equipmentItems[0].name,quantity:1,costTotalCents:E.costAmount(f2._equipmentItems[0]),amountCents:null}],warnings:[],totalCents:null};const report=I.match(parsed,f2._equipmentItems);E.apply(f2,I.applySelection(f2._equipmentItems,report).items);assert.equal(JSON.stringify([f2._equipmentFirstPay,f2._equipmentSecondPay]),paid);assert.equal((await save(owner,before,after)).status,200);assert.equal((await api('data',owner)).data.stores[0]._finance.firstPay.设备费用,1170);
 pass('重复导入或清零未购数量不会清除已录付款，付款和成本独立保存');
 before=(await api('data',pay)).data;const a=C.clone(before),b=C.clone(before);a.stores[0]._finance._equipmentFirstPay['init:catalog-1']=300;b.stores[0]._finance._equipmentFirstPay['init:catalog-2']=11;assert.equal((await save(pay,before,a)).status,200);assert.equal((await save(pay,before,b)).status,200);assert.equal((await api('data',owner)).data.stores[0]._finance.firstPay.设备费用,1231);b.stores[0]._finance._equipmentFirstPay['init:catalog-1']=350;assert.equal((await save(pay,before,b)).status,409);
 pass('不同设备付款可并发合并，相同设备付款冲突受保护');
 const exp=(await api('permissions/export-data',pay,{module:'finance'})).data;assert(exp.equipment.headers.includes('首次结算支付金额（元）'));assert(exp.equipmentChanges.headers.includes('未支付金额（元，未扣佣金）'));assert(!JSON.stringify(exp.equipment.headers).includes('成本'));assert(!JSON.stringify(exp.equipmentChanges.headers).includes('报价'));
 const qexp=(await api('permissions/export-data',quoteOnly,{module:'finance'})).data;assert(!qexp.equipment.headers.some(h=>/支付|付款/.test(h)));assert(!JSON.stringify((await api('permissions',owner)).data.catalog).includes('_equipmentFirstPay'));
 pass('初始与增减项导出均含授权付款列，隐藏金额不泄漏，权限明细不暴露内部记账字段');
};
