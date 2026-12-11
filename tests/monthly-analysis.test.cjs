'use strict';
const assert=require('assert/strict'),C=require('../independent-core');
let passed=0;
const check=(name,fn)=>{fn();passed++;console.log('PASS '+name);};
const fixture=(values,years=[2023,2024,2025,2026])=>{
  const series=years.map((year,i)=>({year,months:values[i]||Array(12).fill(0)}));
  for(const s of series)s.total=s.months.reduce((n,v)=>n+v,0);
  return {series,total:series.reduce((n,s)=>n+s.total,0)};
};
const sample=fixture([[0,0,0,0,0,0,0,4,3,8,7,6],[4,1,14,15,20,8,11,14,16,12,14,43],[0,8,8,11,10,8,14,10,10,11,15,43],[1,1,15,17,19,5,12,6,15,20,13,2]]);
const analyze=(stats,date='2026-12-11T02:00:00Z')=>C.monthlyContractAnalysis(stats,new Date(date));
const item=(result,label)=>result.items.find(x=>x.label===label)?.text;
check('截图示例：474 单；完整月份累计 124 对 105，11 月为 13 单',()=>{
  const before=JSON.stringify(sample),a=analyze(sample);
  assert.match(item(a,'签约规模'),/474 单/);
  assert.equal(item(a,'同期对比'),'2026 年 1—11 月共 124 单，比 2025 年同期增加 19 单（18.1%）。');
  assert.equal(item(a,'最近完整月'),'2026 年 11 月 13 单，比 10 月减少 7 单（35.0%）；比 2025 年 11 月减少 2 单（13.3%）。');
  assert.match(item(a,'高峰月份'),/10 月最高，为 20 单/);
  assert.match(a.note,/12 月尚未结束，已录入 2 单/);
  assert.equal(JSON.stringify(sample),before);
});
check('当月数值变化不影响完整月份比较',()=>{
  const changed=JSON.parse(JSON.stringify(sample));changed.series[3].months[11]=999;changed.total+=997;
  const a=analyze(sample),b=analyze(changed);
  assert.deepEqual(a.items.slice(1),b.items.slice(1));assert.match(b.note,/已录入 999 单/);
});
check('零基数只显示增量；两个时段均为零时显示持平',()=>{
  const a=analyze(fixture([[],[],Array(12).fill(0),[0,0,0,0,0,0,0,0,0,0,2,0]]));
  assert.match(item(a,'同期对比'),/增加 2 单（上期为 0 单，不计算增幅）/);
  const b=analyze(fixture([[],[],Array(12).fill(0),[0,0,0,0,0,0,0,0,0,0,0,2]]));
  assert.match(item(b,'同期对比'),/持平（均为 0 单）/);
  assert(!item(b,'高峰月份'));assert(!JSON.stringify([a,b]).match(/NaN|Infinity/));
});
check('清空筛选时显示无数据，不给出虚假趋势',()=>{
  const a=analyze(fixture([]));assert.equal(a.items.length,1);assert.equal(a.items[0].label,'暂无数据');
});
check('一月比较上一完整年度，二月的环比跨年比较十二月',()=>{
  const january=analyze(sample,'2026-01-15T00:00:00Z');
  assert.match(item(january,'同期对比'),/2025 年 全年共 148 单，比 2024 年同期减少 24 单（14.0%）/);
  assert.match(item(january,'最近完整月'),/^2025 年 12 月 43 单/);
  const february=analyze(sample,'2026-02-01T00:00:00Z');
  assert.match(item(february,'最近完整月'),/2026 年 1 月 1 单，比 2025 年 12 月减少 42 单（97.7%）/);
});
check('北京时间跨年后使用完整的 2026 年，不依赖执行环境时区',()=>{
  const before=analyze(sample,'2026-12-31T15:59:59Z'),after=analyze(sample,'2026-12-31T16:00:00Z');
  assert.match(item(before,'同期对比'),/1—11 月共 124 单/);
  assert.match(item(after,'同期对比'),/2026 年 全年共 126 单，比 2025 年同期减少 22 单（14.9%）/);
  assert(!after.note.includes('尚未结束'));
});
check('未来月份不计入比较和峰值',()=>{
  const a=analyze(fixture([[],[],Array(12).fill(1),[2,3,999,999,0,0,0,0,0,0,0,0]]),'2026-03-15T00:00:00Z');
  assert.match(item(a,'同期对比'),/1—2 月共 5 单/);assert.match(item(a,'高峰月份'),/2 月最高，为 3 单/);
  assert.match(a.note,/尚未到来的月份有 999 单记录/);
});
check('并列高峰全部列出，各月持平时直接说明',()=>{
  const a=analyze(fixture([[5,2,5,...Array(9).fill(0)]],[2025]));
  assert.match(item(a,'高峰月份'),/1、3 月并列最高，各 5 单/);
  const b=analyze(fixture([Array(12).fill(4)],[2025]));assert.match(item(b,'高峰月份'),/各月均为 4 单/);
});
check('缺少上一年时不虚构同比；所有年份在未来时不比较',()=>{
  const a=analyze(fixture([Array(12).fill(1)],[2025]));
  assert.match(item(a,'同期对比'),/没有上一年数据/);
  const b=analyze(sample,'2022-12-01T00:00:00Z');assert.equal(b.items.length,1);assert.match(b.note,/暂无已结束月份/);
});
check('概要仅使用传入的筛选结果，不读取其他筛选或业务数据',()=>{
  const stats=fixture([[],[],[0,0,0,0,0,0,0,0,0,1,1,0],[0,0,0,0,0,0,0,0,0,1,2,0]]);
  const a=analyze(stats);assert.match(item(a,'签约规模'),/共 5 单/);assert.match(item(a,'同期对比'),/共 3 单.*增加 1 单（50.0%）/);
});
console.log('SUCCESS '+passed+' monthly analysis checks');
