(function(){
  'use strict';
  const allowed=(m,a)=>!window.PermissionUI||PermissionUI.can(m,a),editable=(m,c)=>!window.PermissionUI||PermissionUI.level(m,c)>=2&&(m!=='stores'||c!=='E'||PermissionUI.can('stores','link'));
  async function searchableContracts(){if(!window.PermissionUI)return data.tables.contracts.rows;const r=await SessionAuth.request('/jd-api/permissions/store-contract-options'),d=await r.json();if(!r.ok)throw Error(d.message||'合同读取失败');return d.rows;}
  const C=IndependentCore,esc=v=>C.text(v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const names={contracts:'签约信息明细',stores:'门店信息明细'},panels={contracts:'contract-subtab-detail-panel',stores:'storeinfo-subtab-detail-panel'};
  const validId=id=>typeof id==='string'&&/^[A-Z]{1,3}$/.test(id),position=n=>Number.isFinite(n)?Math.max(0,n):0;
  function readPreference(key){try{return JSON.parse(sessionStorage.getItem(key)||'null');}catch(e){return null;}}
  function writePreference(key,value){try{sessionStorage.setItem(key,JSON.stringify(value));}catch(e){}}
  function freshState(){return {search:'',filters:{},sort:null,page:1,pageSize:50,frozen:[],view:{left:0,top:0,pageX:0,pageY:0}};}
  function rememberedState(key){
    const state=freshState(),saved=readPreference('independent_view_'+key),frozen=saved?.frozen||readPreference('independent_frozen_'+key);
    if(Array.isArray(frozen))state.frozen=[...new Set(frozen.filter(validId))];
    if(!saved||saved.version!==1)return state;
    if(typeof saved.search==='string')state.search=saved.search;
    if(Number.isSafeInteger(saved.page)&&saved.page>0)state.page=saved.page;
    if([20,50,100,200,'all'].includes(saved.pageSize))state.pageSize=saved.pageSize;
    if(validId(saved.sort?.id)&&[1,-1].includes(saved.sort.dir))state.sort={id:saved.sort.id,dir:saved.sort.dir};
    for(const [id,f] of Object.entries(saved.filters||{}))if(validId(id)&&f&&typeof f==='object')state.filters[id]={query:typeof f.query==='string'?f.query:'',blank:['empty','filled'].includes(f.blank)?f.blank:'',exact:Array.isArray(f.exact)?f.exact.filter(v=>typeof v==='string'):[],min:typeof f.min==='string'?f.min:'',max:typeof f.max==='string'?f.max:''};
    for(const field of Object.keys(state.view))state.view[field]=position(saved.view?.[field]);
    return state;
  }
  const states={contracts:rememberedState('contracts'),stores:rememberedState('stores')},frozenObservers={},restoring=new Set(),restoreVersions={};
  const selections={contracts:new Map(),stores:new Map()};
  let data=null,role='',dialog=null,loading=false,generation=0,currentKey=null;
  let monthlyMode='nonChannel',monthlyStatus='all',monthlySource='all',monthlyRecruiter='all',monthlyChart=null,monthlyObserver=null;
  const monthlyPanel=()=>document.getElementById('contract-subtab-dashboard-panel');
  const monthlyVisible=()=>active('contracts')&&monthlyPanel()?.style.display!=='none'&&!!monthlyPanel();
  function disposeMonthly(){monthlyObserver?.disconnect();monthlyObserver=null;monthlyChart?.dispose();monthlyChart=null;}
  function monthlyError(error){
    const root=monthlyPanel();if(!root)return;disposeMonthly();root.classList.add('im-root');
    root.innerHTML='<section class="im-monthly-card"><h3>月度签约数据</h3><p role="alert">'+esc(message(error))+'</p></section>';
    root.firstElementChild.append(button(error.status===401?'重新登录':'重试',()=>error.status===401?showLoginModal():reload('contracts')));
  }
  function monthlyFilter(root,key,label,selection,options,onChange){
    const picker=root.querySelector('#im-monthly-'+key),choices=options.map(option=>({...option}));
    if(Array.isArray(selection))for(const value of selection)if(!choices.some(option=>option.value===value))choices.push({value,count:0});
    const selected=value=>Array.isArray(selection)?selection.includes(value):selection==='all'||selection==='nonChannel'&&value!=='渠道店';
    const selectedValues=choices.filter(option=>selected(option.value)).map(option=>option.value),display=value=>value||'未填写';
    const scope=selection==='all'?({mode:'全部店型',status:'全部状态',source:'全部来源',recruiter:'全部招商'}[key]):selection==='nonChannel'?'非渠道店（默认）':selectedValues.length?selectedValues.map(display).join('、'):'未选择';
    if(!picker.querySelector('summary')){
      picker.innerHTML='<summary><span class="im-monthly-filter-label"></span><span class="im-monthly-filter-selection"></span></summary><div class="im-monthly-filter-menu"><div class="im-monthly-filter-actions"></div><div class="im-monthly-filter-options" role="group"></div><p class="im-monthly-filter-help">可多选，勾选后立即更新；清空后显示 0 单。</p></div>';
      picker.querySelector('.im-monthly-filter-label').textContent=label;
      picker.querySelector('.im-monthly-filter-options').setAttribute('aria-label',label);
      const actions=picker.querySelector('.im-monthly-filter-actions');
      actions.append(button('全选',()=>onChange('all')),button('清空',()=>onChange([])));
      if(key==='mode')actions.append(button('恢复默认',()=>onChange('nonChannel')));
      picker.onkeydown=e=>{if(e.key==='Escape'){picker.open=false;picker.querySelector('summary').focus();e.stopPropagation();}};
    }
    picker.querySelector('.im-monthly-filter-selection').textContent=Array.isArray(selection)&&selectedValues.length>1?'已选 '+selectedValues.length+' 项':scope;
    picker.querySelector('summary').title=label+'：'+scope;
    const list=picker.querySelector('.im-monthly-filter-options'),existing=new Map([...list.children].map(item=>[item.querySelector('input').value,item]));
    for(const option of choices){
      let item=existing.get(option.value);
      if(!item){item=document.createElement('label');const checkbox=document.createElement('input'),name=document.createElement('span'),count=document.createElement('span');checkbox.type='checkbox';checkbox.value=option.value;name.className='im-monthly-option-label';count.className='im-monthly-option-count';item.append(checkbox,name,count);list.append(item);}
      existing.delete(option.value);
      const checkbox=item.querySelector('input');checkbox.checked=selected(option.value);
      checkbox.onchange=()=>{const next=new Set(selectedValues);if(checkbox.checked)next.add(option.value);else next.delete(option.value);onChange([...next]);};
      item.querySelector('.im-monthly-option-label').textContent=display(option.value);
      item.querySelector('.im-monthly-option-count').textContent=option.count+' 单';
    }
    for(const item of existing.values())item.remove();
    return scope;
  }
  let monthlyRequest=0;
  async function renderMonthly(){
    const root=monthlyPanel();if(!root||!data)return;
    if(!allowed('contracts','dashboard')){root.textContent='当前账号未开通签约信息看板';return;}
    const request=++monthlyRequest;let stats;try{if(window.PermissionUI){const response=await SessionAuth.request('/jd-api/permissions/monthly',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({mode:monthlyMode,status:monthlyStatus,source:monthlySource,recruiter:monthlyRecruiter})});const result=await response.json();if(!response.ok)throw Error(result.message);if(request!==monthlyRequest)return;stats=result.stats;}else stats=C.monthlyContracts(data.tables.contracts,monthlyMode,monthlyStatus,monthlySource,monthlyRecruiter);}catch(e){if(request===monthlyRequest)monthlyError(e);return;}
    root.classList.add('im-root');
    if(!root.querySelector('.im-monthly-chart')){
      disposeMonthly();
      root.innerHTML='<section class="im-monthly-card" aria-labelledby="im-monthly-title"><div class="im-monthly-heading"><div><h3 id="im-monthly-title">月度签约数据</h3><p class="im-note">按客户签约日期统计 · 2023—2026 年</p></div><div class="im-monthly-controls"><details id="im-monthly-source" class="im-monthly-filter"></details><details id="im-monthly-recruiter" class="im-monthly-filter"></details><details id="im-monthly-mode" class="im-monthly-filter"></details><details id="im-monthly-status" class="im-monthly-filter"></details></div></div><div class="im-monthly-totals"></div><p class="im-monthly-summary im-note" role="status" aria-live="polite"></p><div class="im-monthly-chart" role="img" aria-label="2023年至2026年月度签约数量折线图，详细数字可在下方月度明细查看"></div><p class="im-monthly-chart-error im-note" hidden></p><details class="im-monthly-details"><summary>查看月度明细</summary><div class="im-monthly-table-wrap"></div></details><p class="im-monthly-rule im-note">统计已保存的签约记录，每条记录计 1 单；不受签约明细的搜索、筛选及分页影响。同一筛选内满足任意勾选项即可，线索来源、所属招商、店型与客户状态需同时满足。客户状态按明细当前显示值判断，包含自动判断及手动填写。</p><section class="im-monthly-analysis" aria-labelledby="im-monthly-analysis-title"><h4 id="im-monthly-analysis-title">分析概要</h4><p class="im-monthly-analysis-scope im-note"></p><ul class="im-monthly-analysis-list" aria-live="polite"></ul><p class="im-monthly-analysis-note im-note"></p></section></section>';
      root.querySelector('.im-monthly-controls').append(button('刷新',()=>reload('contracts')));
    }
    const sourceScope=monthlyFilter(root,'source','客户线索来源',monthlySource,stats.sources.map(({source,count})=>({value:source,count})),selection=>{monthlySource=selection;renderMonthly();});
    const recruiterScope=monthlyFilter(root,'recruiter','客户所属招商',monthlyRecruiter,stats.recruiters.map(({recruiter,count})=>({value:recruiter,count})),selection=>{monthlyRecruiter=selection;renderMonthly();});
    const scope=monthlyFilter(root,'mode','客户签约店型模式',monthlyMode,stats.modes.map(({mode,count})=>({value:mode,count})),selection=>{monthlyMode=selection;renderMonthly();});
    const statusScope=monthlyFilter(root,'status','客户状态',monthlyStatus,stats.statuses.map(({status,count})=>({value:status,count})),selection=>{monthlyStatus=selection;renderMonthly();});

    root.querySelector('.im-monthly-totals').innerHTML=stats.series.map(s=>'<div><span>'+s.year+' 年</span><strong>'+s.total+'<small> 单</small></strong></div>').join('');
    root.querySelector('.im-monthly-summary').textContent='当前：'+sourceScope+' · '+recruiterScope+' · '+scope+' · '+statusScope+' · 四年合计 '+stats.total+' 单。'+(monthlyMode==='nonChannel'?'默认排除渠道店。':'')+'已排除客户职业为“店长改制”的记录。'+(monthlyStatus==='all'?'全部状态包含已解约客户。':'')+(stats.total===0?'当前条件下暂无签约数据。':'')+(stats.invalidDate?'有 '+stats.invalidDate+' 条签约日期未填写或无效，未计入。':'')+(stats.outsideYears?'有 '+stats.outsideYears+' 条签约日期不在 2023—2026 年，未计入。':'')+(monthlyMode==='nonChannel'&&stats.modes.some(m=>m.mode===''&&m.count)?'店型未填写的记录也计入非渠道店。':'');
    root.querySelector('.im-monthly-table-wrap').innerHTML='<table class="im-monthly-table"><caption>各年份每月签约数量（单）</caption><thead><tr><th scope="col">月份</th>'+stats.years.map(y=>'<th scope="col">'+y+' 年</th>').join('')+'</tr></thead><tbody>'+stats.months.map((m,i)=>'<tr><th scope="row">'+m+' 月</th>'+stats.series.map(s=>'<td>'+s.months[i]+'</td>').join('')+'</tr>').join('')+'</tbody><tfoot><tr><th scope="row">合计</th>'+stats.series.map(s=>'<td>'+s.total+'</td>').join('')+'</tr></tfoot></table>';
    const analysis=C.monthlyContractAnalysis(stats);
    root.querySelector('.im-monthly-analysis-scope').textContent='当前筛选：'+sourceScope+' · '+recruiterScope+' · '+scope+' · '+statusScope;
    root.querySelector('.im-monthly-analysis-list').innerHTML=analysis.items.map(item=>'<li><strong>'+esc(item.label)+'</strong><span>'+esc(item.text)+'</span></li>').join('');
    root.querySelector('.im-monthly-analysis-note').textContent=analysis.note;
    const container=root.querySelector('.im-monthly-chart'),chartError=root.querySelector('.im-monthly-chart-error');
    try{
      if(!window.echarts)throw Error('图表组件未加载，可展开下方月度明细查看数据。');
      if(!monthlyChart){monthlyChart=window.echarts.init(container);if(window.ResizeObserver){monthlyObserver=new window.ResizeObserver(()=>{if(monthlyVisible())monthlyChart?.resize();});monthlyObserver.observe(container);}}
      monthlyChart.setOption({color:['#1677ff','#13a8a8','#8b5cf6','#f59e0b'],animationDuration:300,legend:{top:8,data:stats.years.map(String)},tooltip:{trigger:'axis',axisPointer:{type:'line'},valueFormatter:value=>value+' 单',confine:true},grid:{left:25,right:20,top:65,bottom:20,containLabel:true},xAxis:{type:'category',boundaryGap:false,data:stats.months.map(m=>m+'月'),axisTick:{alignWithLabel:true},axisLabel:{interval:0}},yAxis:{type:'value',name:'签约数量（单）',min:0,minInterval:1,splitLine:{lineStyle:{color:'#edf0f5'}}},series:stats.series.map(s=>({name:String(s.year),type:'line',data:s.months,symbol:'circle',symbolSize:7,lineStyle:{width:2.5},emphasis:{focus:'series'}}))},true);
      monthlyChart.resize();chartError.hidden=true;
    }catch(e){chartError.hidden=false;chartError.textContent='图表暂时无法显示，请查看下方月度明细。';}
  }
  const nextFrame=fn=>window.requestAnimationFrame?window.requestAnimationFrame(fn):fn();
  function remember(key){writePreference('independent_view_'+key,{version:1,...states[key]});}
  function visible(key){const root=document.getElementById(panels[key]);return active(key)&&root&&root.style.display!=='none'&&(!root.getClientRects||root.getClientRects().length>0);}
  function captureView(key){
    const wrap=document.getElementById(panels[key])?.querySelector('.im-table-wrap');if(currentKey!==key||!wrap||!visible(key)||restoring.has(key))return;
    states[key].view={left:position(wrap.scrollLeft),top:position(wrap.scrollTop),pageX:position(window.scrollX),pageY:position(window.scrollY)};remember(key);
  }
  function captureVisible(){for(const key of Object.keys(panels))captureView(key);}
  function restoreView(key){
    const version=restoreVersions[key]=(restoreVersions[key]||0)+1,stamp=generation;
    restoring.add(key);remember(key);
    function apply(){if(generation!==stamp||version!==restoreVersions[key]||!visible(key))return;const wrap=document.getElementById(panels[key])?.querySelector('.im-table-wrap');if(!wrap)return;const v=states[key].view;wrap.scrollLeft=v.left;wrap.scrollTop=v.top;window.scrollTo?.({left:v.pageX,top:v.pageY,behavior:'instant'});}
    apply();nextFrame(()=>{apply();nextFrame(()=>{if(generation!==stamp||version!==restoreVersions[key])return;restoring.delete(key);captureView(key);});});
  }
  function message(e){return e.message||'操作失败，请稍后重试';}
  function requestId(){return typeof crypto.randomUUID==='function'?crypto.randomUUID():Array.from(crypto.getRandomValues(new Uint8Array(16)),x=>x.toString(16).padStart(2,'0')).join('');}
  async function api(body){
    const response=await (window.SessionAuth?.request||fetch)('/jd-api/independent',{method:body?'POST':'GET',headers:{'Content-Type':'application/json','X-Requested-With':'XMLHttpRequest'},...(body?{body:JSON.stringify(body)}:{})});
    const result=await response.json();if(!response.ok){const e=Error(result.message||'请求失败');e.status=response.status;throw e;}return result;
  }
  function button(label,fn,cls=''){const b=document.createElement('button');b.type='button';b.className='im-btn '+cls;b.textContent=label;b.onclick=fn;return b;}
  function active(key){return document.getElementById(key==='contracts'?'tab-contract':'tab-storeinfo')?.classList.contains('active');}
  function revealGeneratedStore(key){
    const id=readPreference('independent_new_store');
    if(key!=='stores'||!active(key)||!id||!data.tables.stores.rows.some(row=>row.id===id))return false;
    states.stores.search='';states.stores.filters={};states.stores.page=1;states.stores.view.top=0;states.stores.view.pageY=0;selections.stores.clear();
    sessionStorage.removeItem('independent_new_store');remember('stores');return true;
  }
  function render(key,capture=true){
    if(!allowed(key,'view')&&!monthlyVisible()){const root=document.getElementById(panels[key]);if(root)root.textContent='当前账号未开通此明细的查看权限';return;}
    if(key==='contracts'&&monthlyVisible()){renderMonthly();return;}
    const root=document.getElementById(panels[key]);if(!root||!data)return;const revealed=revealGeneratedStore(key);if(capture&&!revealed)captureView(key);restoring.add(key);root.classList.add('im-root');
    root.innerHTML='<div class="im-toolbar"></div><div class="im-bulkbar"></div><div class="im-summary"></div><div class="im-table-wrap"></div><div class="im-pagination"></div>';
    const bar=root.querySelector('.im-toolbar'),search=document.createElement('input');search.className='im-search';search.placeholder='搜索全部列…';search.setAttribute('aria-label','搜索'+names[key]);search.value=states[key].search;
    search.oninput=()=>{selections[key].clear();states[key].search=search.value;states[key].page=1;drawRows(key,{top:true});};bar.append(search,button('新增记录',()=>editRecord(key)),button('刷新',()=>reload(key)),button('清除筛选与排序',()=>{selections[key].clear();Object.assign(states[key],{search:'',filters:{},sort:null});search.value='';drawRows(key);}));
    bar.append(button('取消全部冻结',()=>setFrozen(key,[]),'im-freeze-reset'));
    if(allowed(key,'schema'))bar.append(button('列设置',()=>editSchema(key)));
    {
      const count=associationIssues(key).length,b=button('关联异常（'+count+'）',()=>showAssociationIssues(key),count?'im-warning':'');
      b.title=key==='stores'?'单独查看费用无法匹配、合同重复或同一合同对应多家门店的记录':'单独查看合同重复、多家门店及状态冲突等需要核对的记录';bar.append(b);
    }
    const exportButton=button('导出 Excel',()=>exportTable(key));exportButton.title='按当前搜索、筛选和排序导出全部符合条件的已保存记录，不受每页条数限制';bar.append(exportButton);
    const pageSizeLabel=document.createElement('label'),pageSizeSelect=document.createElement('select');pageSizeLabel.className='im-page-size';pageSizeLabel.append(document.createTextNode('每页显示：'));pageSizeSelect.setAttribute('aria-label',names[key]+'每页显示条数');pageSizeSelect.innerHTML=[20,50,100,200,'all'].map(size=>`<option value="${size}">${size==='all'?'全部':size+' 条'}</option>`).join('');pageSizeSelect.value=String(states[key].pageSize);pageSizeSelect.onchange=()=>{states[key].pageSize=pageSizeSelect.value==='all'?'all':Number(pageSizeSelect.value);states[key].page=1;drawRows(key,{top:true});};pageSizeLabel.append(pageSizeSelect);bar.append(pageSizeLabel);
    const note=document.createElement('span');note.className='im-note';note.textContent='新增 / 编辑后点击保存生效';bar.append(note);
    const bulk=root.querySelector('.im-bulkbar'),count=document.createElement('span');count.className='im-selection-count';count.setAttribute('aria-live','polite');bulk.append(count,button('批量编辑',()=>editSelected(key),'im-bulk-edit'),button('批量删除',()=>deleteSelected(key),'im-danger im-bulk-delete'),button('选择全部筛选结果',()=>{selections[key]=new Map(C.filterRows(data,key,states[key]).map(row=>[row.id,row.version]));updateSelection(key);},'im-select-results'),button('清空选择',()=>{selections[key].clear();updateSelection(key);},'im-clear-selection'));
    const selectionNote=document.createElement('span');selectionNote.className='im-note';selectionNote.textContent='支持跨页勾选；修改搜索或筛选条件后清空选择';bulk.append(selectionNote);
    for(const b of bar.querySelectorAll('button')){if(b.textContent==='新增记录'&&!allowed(key,'create')||b.textContent==='导出 Excel'&&!allowed(key,'export')||b.textContent.startsWith('关联异常')&&window.PermissionUI?.current()?.role!=='superadmin')b.hidden=true;}
    root.querySelector('.im-table-wrap').onscroll=()=>{if(!dialog)captureView(key);};drawRows(key);
  }
  function updateSelection(key){
    const root=document.getElementById(panels[key]),selected=selections[key],boxes=[...root.querySelectorAll('.im-row-select')];
    for(const box of boxes){box.checked=selected.has(box.dataset.rowId);box.closest('tr').classList.toggle('im-row-selected',box.checked);}
    const checked=boxes.filter(box=>box.checked).length,all=root.querySelector('.im-page-select');if(all){all.checked=boxes.length>0&&checked===boxes.length;all.indeterminate=checked>0&&checked<boxes.length;all.disabled=!boxes.length;}
    root.querySelector('.im-selection-count').textContent='已选 '+selected.size+' 条';
    for(const name of ['.im-bulk-edit','.im-bulk-delete','.im-clear-selection'])root.querySelector(name).disabled=!selected.size||(name==='.im-bulk-edit'&&!allowed(key,'batchEdit'))||(name==='.im-bulk-delete'&&!allowed(key,'batchDelete'));
    const matches=C.filterRows(data,key,states[key]).length,selectResults=root.querySelector('.im-select-results');selectResults.textContent='选择全部筛选结果（'+matches+' 条）';selectResults.disabled=!matches;
  }
  function setFrozen(key,ids){
    states[key].frozen=ids;drawRows(key);
  }
  function frozenCell(cell,id){cell.classList.add('im-frozen-cell');cell.dataset.frozenId=id;cell.style.setProperty('--im-frozen-left','var(--im-left-'+id+', 0px)');}
  function layoutFrozen(key,grid){
    frozenObservers[key]?.disconnect();delete frozenObservers[key];
    const headers=[...grid.querySelectorAll('thead .im-frozen-cell')];
    function measure(){
      const widths=headers.map(th=>th.getBoundingClientRect?.().width||0);if(widths.some(w=>!w))return;
      let left=0;headers.forEach((th,i)=>{grid.style.setProperty('--im-left-'+th.dataset.frozenId,left+'px');left+=widths[i];});
    }
    measure();if(typeof ResizeObserver!=='undefined'){const observer=new ResizeObserver(measure);headers.forEach(th=>observer.observe(th));frozenObservers[key]=observer;}
  }
  function drawRows(key,reset={}){
    captureView(key);restoring.add(key);if(reset.top)states[key].view.top=0;
    const root=document.getElementById(panels[key]),state=states[key],table=data.tables[key],rows=C.filterRows(data,key,state),size=state.pageSize==='all'?Math.max(1,rows.length):state.pageSize,totalPages=Math.max(1,Math.ceil(rows.length/size));state.page=Math.min(state.page,totalPages);
    state.frozen=state.frozen.filter(id=>table.columns.some(c=>c.id===id));
    state.filters=Object.fromEntries(Object.entries(state.filters).filter(([id])=>table.columns.some(c=>c.id===id)));if(state.sort&&!table.columns.some(c=>c.id===state.sort.id))state.sort=null;
    const frozenColumns=state.frozen.map(id=>table.columns.find(c=>c.id===id)),otherColumns=table.columns.filter(c=>!state.frozen.includes(c.id)),columns=[...frozenColumns,...otherColumns];
    root.querySelector('.im-freeze-reset').disabled=!state.frozen.length;
    root.querySelector('.im-summary').textContent=`共 ${table.rows.length} 条，当前符合条件 ${rows.length} 条。${state.sort?'当前按所选列排序；清除排序可恢复默认倒序。':'默认按新增先后倒序，最新记录在前。'}每列可筛选、排序、冻结；“待核对”可点击查看原因。`+(key==='stores'?' 自动生成的门店置顶（新生成的在前）。':'');
    const grid=document.createElement('table');grid.className='im-table';grid.innerHTML='<thead><tr></tr></thead><tbody></tbody>';
    const header=grid.querySelector('thead tr'),editHeader=document.createElement('th');editHeader.className='im-edit-col im-frozen-end';editHeader.textContent='编辑 / 核对';frozenCell(editHeader,'edit');
    const pageSelectLabel=document.createElement('label'),pageSelect=document.createElement('input');pageSelect.type='checkbox';pageSelect.className='im-page-select';pageSelect.setAttribute('aria-label','全选本页'+names[key]);pageSelectLabel.className='im-page-select-label';pageSelectLabel.append(pageSelect,document.createTextNode('本页全选'));editHeader.append(pageSelectLabel);
    pageSelect.onchange=()=>{for(const row of rows.slice((state.page-1)*size,state.page*size)){if(pageSelect.checked)selections[key].set(row.id,row.version);else selections[key].delete(row.id);}updateSelection(key);};
    for(const col of columns){const th=document.createElement('th');th.dataset.columnId=col.id;const frozen=state.frozen.includes(col.id),sorted=state.sort?.id===col.id,filtered=!!state.filters[col.id];if(frozen)frozenCell(th,col.id);th.innerHTML=`<div class="im-col-heading"><div class="im-col-label">${esc(col.label)}</div></div>`;const heading=th.querySelector('.im-col-heading');
      if(sorted){th.setAttribute('aria-sort',state.sort.dir===1?'ascending':'descending');const mark=document.createElement('span');mark.className='im-col-status';mark.textContent=state.sort.dir===1?' ↑':' ↓';th.querySelector('.im-col-label').append(mark);}
      const menu=document.createElement('select');menu.className='im-col-menu'+(filtered?' im-selected':'');menu.setAttribute('aria-label',col.label+'列操作');menu.title=col.label+'：排序、筛选、冻结'+(filtered?'（已筛选）':'')+(frozen?'（已冻结）':'');
      menu.innerHTML=`<option value="">${filtered?'已筛选':'操作'}</option><option value="asc">升序${sorted&&state.sort.dir===1?'（当前）':''}</option><option value="desc">降序${sorted&&state.sort.dir===-1?'（当前）':''}</option><option value="filter">${filtered?'修改筛选':'筛选'}</option><option value="freeze">${frozen?'取消冻结':'冻结'}</option>`;
      menu.onchange=()=>{const action=menu.value;menu.value='';if(action==='asc'||action==='desc'){state.sort={id:col.id,dir:action==='asc'?1:-1};drawRows(key);}else if(action==='filter')editFilter(key,col);else if(action==='freeze')setFrozen(key,frozen?state.frozen.filter(id=>id!==col.id):[col.id,...state.frozen]);};heading.append(menu);header.append(th);
    }
    header.insertBefore(editHeader,header.children[frozenColumns.length]||null);
    const deleteHeader=document.createElement('th');deleteHeader.className='im-delete-col';deleteHeader.textContent='删除';header.append(deleteHeader);
    for(const row of rows.slice((state.page-1)*size,state.page*size)){
      const tr=document.createElement('tr'),op=document.createElement('td'),actions=document.createElement('div');tr.dataset.rowId=row.id;op.className='im-edit-col im-frozen-end';frozenCell(op,'edit');actions.className='im-row-actions';const select=document.createElement('input');select.type='checkbox';select.className='im-row-select';select.dataset.rowId=row.id;select.setAttribute('aria-label','选择序号 '+C.text(row.values.A));select.onchange=()=>{if(select.checked)selections[key].set(row.id,row.version);else selections[key].delete(row.id);updateSelection(key);};actions.append(select);if(allowed(key,'edit'))actions.append(button('编辑',()=>editRecord(key,row.id)));op.append(actions);const warnings=C.warnings(data,key,row);
      if(warnings.length){const b=button('待核对 '+warnings.length,()=>showWarnings(warnings));b.classList.add('im-warning');b.title=warnings.join('\n');op.append(b);}
      for(const col of columns){const td=document.createElement('td');td.dataset.columnId=col.id;if(state.frozen.includes(col.id))frozenCell(td,col.id);td.textContent=C.text(C.value(data,key,row,col))||'—';tr.append(td);}tr.insertBefore(op,tr.children[frozenColumns.length]||null);const remove=document.createElement('td');remove.className='im-delete-col';if(allowed(key,'delete'))remove.append(button('删除',()=>deleteRecord(key,row.id),'im-danger'));tr.append(remove);grid.querySelector('tbody').append(tr);
    }
    if(!rows.length){const tr=document.createElement('tr'),td=document.createElement('td');td.colSpan=table.columns.length+2;td.textContent='没有符合条件的记录';tr.append(td);grid.querySelector('tbody').append(tr);}
    root.querySelector('.im-table-wrap').replaceChildren(grid);
    layoutFrozen(key,grid);
    const pager=root.querySelector('.im-pagination'),prev=button('上一页',()=>{state.page--;drawRows(key,{top:true});}),next=button('下一页',()=>{state.page++;drawRows(key,{top:true});});prev.disabled=state.page===1;next.disabled=state.page===totalPages;
    const label=document.createElement('span');label.textContent=`第 ${state.page} / ${totalPages} 页 · ${state.pageSize==='all'?'显示全部 '+rows.length+' 条':'每页 '+size+' 条'}`;pager.replaceChildren(prev,label,next);
    updateSelection(key);restoreView(key);
  }
  async function exportTable(key){
    if(!allowed(key,'export'))return;
    try{await window.PermissionUI?.exportCheck(key);}catch(e){alert(e.message);return;}
    const root=document.getElementById(panels[key]),summary=root.querySelector('.im-summary');summary.setAttribute('role','status');
    try{
      if(typeof XLSX==='undefined')throw Error('Excel 导出组件未加载，请刷新页面后重试');
      const table=data.tables[key],rows=C.filterRows(data,key,states[key]);
      // Use saved values, including resolved references and calculated elapsed days, across all pages.
      const values=[table.columns.map(col=>col.label),...rows.map(row=>table.columns.map(col=>C.text(C.value(data,key,row,col))))];
      const sheet=XLSX.utils.aoa_to_sheet(values);
      rows.forEach((row,r)=>table.columns.forEach((col,c)=>{
        const cell=sheet[XLSX.utils.encode_cell({r:r+1,c})],text=values[r+1][c],day=col.type==='date'?C.day(text):null;
        if(day!==null){cell.t='n';cell.v=day+25569;cell.z='yyyy-mm-dd';}
        else if(['number','elapsed'].includes(col.type)&&/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(text)&&Number.isFinite(Number(text))&&!/^[-+]?0\d/.test(text)&&text.replace(/[^0-9]/g,'').length<=15){cell.t='n';cell.v=Number(text);const decimals=(text.split('.')[1]||'').length;cell.z=decimals?'0.'+'0'.repeat(decimals):'0';}
        // Identifiers, leading zeroes and long numbers remain explicit text, never formulas.
      }));
      const width=value=>[...value].reduce((n,ch)=>n+(/[^\x00-\xff]/.test(ch)?2:1),0);
      sheet['!cols']=table.columns.map((col,c)=>({wch:values.reduce((max,row)=>Math.max(max,Math.min(40,width(row[c]))+2),14)}));
      sheet['!autofilter']={ref:sheet['!ref']};
      const workbook=XLSX.utils.book_new();XLSX.utils.book_append_sheet(workbook,sheet,names[key]);
      const date=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
      XLSX.writeFile(workbook,names[key]+'_'+date+'.xlsx');
      summary.textContent=`已生成 ${rows.length} 条记录的 Excel 下载文件（按当前筛选和排序，包含全部页）。`;
    }catch(e){summary.textContent='导出失败：'+message(e);}
  }
  function close(force=false){if(!dialog)return;if(dialog.saving)return;if(!force&&dialog.dirty&&!confirm('尚未保存，确定放弃本次修改？'))return;const focus=dialog.focus;dialog.el.remove();dialog=null;focus?.focus({preventScroll:true});}
  function modal(title,narrow=false){
    if(dialog)return null;captureVisible();const el=document.createElement('div');el.className='im-overlay';el.innerHTML=`<form class="im-dialog ${narrow?'im-narrow':''}" role="dialog" aria-modal="true" aria-labelledby="im-title"><div class="im-dialog-header"><h3 id="im-title">${esc(title)}</h3></div><div class="im-dialog-body"></div><div class="im-dialog-footer"><div class="im-error" role="alert"></div></div></form>`;
    const form=el.querySelector('form'),body=el.querySelector('.im-dialog-body'),footer=el.querySelector('.im-dialog-footer'),error=footer.querySelector('.im-error');const d={el,form,body,footer,error,dirty:false,saving:false,focus:document.activeElement};dialog=d;
    el.querySelector('.im-dialog-header').append(button('关闭',()=>close()));footer.append(button('取消',()=>close()));form.oninput=()=>d.dirty=true;form.onchange=()=>d.dirty=true;
    form.onsubmit=e=>e.preventDefault();el.onkeydown=e=>{if(e.key==='Escape'){e.preventDefault();close();}if(e.key==='Tab'){const list=[...el.querySelectorAll('input,select,textarea,button')].filter(x=>!x.disabled&&x.offsetParent!==null),first=list[0],last=list.at(-1);if(e.shiftKey&&document.activeElement===first){e.preventDefault();last?.focus();}else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first?.focus();}}};document.body.append(el);el.querySelector('button').focus({preventScroll:true});return d;
  }
  function showWarnings(warnings){const d=modal('记录待核对事项',true);if(!d)return;d.body.innerHTML='<p class="im-note">原记录已保留。历史问题不会导致记录被删除。</p><ul>'+warnings.map(w=>'<li>'+esc(w)+'</li>').join('')+'</ul>';}
  function associationIssues(key='contracts'){return key==='stores'?data.tables.stores.rows.filter(r=>C.storeFeeAssociation(data,r).issues.length):data.tables.contracts.rows.filter(r=>r.contractSummary?.issues.length);}
  function storeFeeIssueValues(rows){
    return [['门店序号','门店名称','客户合同编号','客户姓名','同合同门店（序号 / 名称）','待处理原因'],...rows.map(row=>{
      const s=C.storeFeeAssociation(data,row);
      return [row.values.A,row.values.C,s.contract?.values.C||row.values.E,s.contract?.values.B||row.values.F,s.stores.map(r=>(r.values.A||'序号未填写')+' / '+(r.values.C||'门店名称待填写')).join('\n')||'未匹配',s.issues.join('\n')].map(C.text);
    })];
  }
  function associationIssueValues(rows){
    return [['客户序号','客户姓名','合同编号','门店明细（序号 / 名称 / 状态）','筹建项目（名称 / 状态）','匹配到的状态及依据','待处理原因'],...rows.map(row=>{
      const s=row.contractSummary;
      return [row.values.A,row.values.B,row.values.C,s.stores.map(r=>(r.sequence||'序号未填写')+' / '+r.name+' / '+r.status).join('\n')||'未匹配',s.projects.map(r=>r.name+' / '+r.status).join('\n')||'未匹配',s.candidates.map(c=>c.status+'：'+c.reasons.join('；')).join('\n')||'无有效状态',s.issues.join('\n')].map(C.text);
    })];
  }
  function showAssociationIssues(key='contracts'){
    const rows=associationIssues(key),d=modal((key==='stores'?'门店费用':'签约信息')+' · 关联异常（'+rows.length+'）');if(!d)return;
    d.el.querySelector('.im-dialog').classList.add('im-association-dialog');
    const note=document.createElement('p');note.className='im-banner';note.textContent=key==='stores'?'这里列出全部门店中的费用关联异常，不受主表筛选影响。请核对客户合同编号及门店关联；费用以签约信息明细为准。':'这里列出全部签约记录中的关联异常，不受主表筛选影响。请核对并修改来源记录；系统不会合并门店或自动选择冲突状态。';d.body.append(note);
    if(!rows.length){const p=document.createElement('p');p.textContent='暂无关联异常';d.body.append(p);return;}
    const values=key==='stores'?storeFeeIssueValues(rows):associationIssueValues(rows),wrap=document.createElement('div'),table=document.createElement('table');wrap.className='im-association-wrap';table.className='im-association-table';
    values.forEach((values,index)=>{const tr=document.createElement('tr');for(const value of values){const cell=document.createElement(index?'td':'th');cell.textContent=value;tr.append(cell);}table.append(tr);});wrap.append(table);d.body.append(wrap);
    d.footer.append(button('导出异常清单',()=>{try{if(typeof XLSX==='undefined')throw Error('Excel 导出组件未加载');const book=XLSX.utils.book_new(),sheet=XLSX.utils.aoa_to_sheet(values);sheet['!cols']=[12,18,22,40,40,50,50].map(wch=>({wch}));sheet['!autofilter']={ref:sheet['!ref']};XLSX.utils.book_append_sheet(book,sheet,'关联异常');XLSX.writeFile(book,key==='stores'?'门店费用关联异常.xlsx':'签约关联异常.xlsx');}catch(e){d.error.textContent='导出失败：'+message(e);}},'im-primary'));
  }
  function deleteRecord(key,id){
    if(!allowed(key,'delete'))return;
    const table=data.tables[key],row=table.rows.find(r=>r.id===id);if(!row)return;
    const d=modal('确认删除 · '+names[key],true);if(!d)return;
    const fields=key==='contracts'?['A','B','C']:['A','C','E'];
    d.body.innerHTML='<p>确认删除以下记录？</p><dl class="im-delete-info">'+fields.map(id=>{const col=table.columns.find(c=>c.id===id);if(!col)return '';return '<dt>'+esc(col.label)+'</dt><dd>'+esc(C.value(data,key,row,col)||'未填写')+'</dd>';}).join('')+'</dl>';
    const linked=key==='contracts'?data.tables.stores.rows.filter(r=>r.contractId===id):[];
    const note=document.createElement('p');note.className=linked.length?'im-banner':'im-note';note.textContent=linked.length?'此合同仍被 '+linked.length+' 条门店信息引用，请先在门店信息中解除或更换合同关联，再删除。':'确认后该记录将从列表中移除，其他记录的序号保持不变。';d.body.append(note);
    if(linked.length)return;
    d.footer.append(button('确认删除',()=>save(d,{action:'delete',table:key,schemaVersion:table.schemaVersion,id:row.id,version:row.version}),'im-danger'));
  }
  function selectedDialog(key,title){
    const selected=selections[key];if(!selected.size)return null;const table=data.tables[key],d=modal(title+' · '+names[key]);if(!d)return null;
    const targets=[...selected].map(([id,version])=>({id,version})),rows=targets.map(t=>table.rows.find(row=>row.id===t.id));
    if(targets.some((target,i)=>!rows[i]||target.version!==rows[i].version)){d.error.textContent='部分选中记录已被修改或删除，请关闭弹窗、刷新并重新勾选后再操作。';return null;}
    const detail=document.createElement('details'),summary=document.createElement('summary'),list=document.createElement('ul');detail.className='im-selection-preview';summary.textContent='查看已选 '+rows.length+' 条记录';
    for(const row of rows){const item=document.createElement('li');item.textContent='序号 '+C.text(row.values.A)+' · '+(C.text(row.values[key==='contracts'?'B':'C'])||'名称未填写')+' · 合同 '+(C.text(row.values[key==='contracts'?'C':'E'])||'未填写');list.append(item);}detail.append(summary,list);d.body.append(detail);
    return {d,table,rows,targets};
  }
  function deleteSelected(key){
    if(!allowed(key,'batchDelete'))return;
    const context=selectedDialog(key,'批量删除');if(!context)return;const {d,table,rows,targets}=context;
    const note=document.createElement('p');note.className='im-banner';note.textContent='即将删除选中的 '+rows.length+' 条记录。其他记录及其序号保持不变，请核对上方记录清单。';d.body.append(note);
    if(key==='contracts'){
      const linked=new Set(data.tables.stores.rows.map(row=>row.contractId)),blocked=rows.filter(row=>linked.has(row.id));
      if(blocked.length){d.error.textContent=blocked.length+' 条合同仍被门店引用（序号：'+blocked.map(row=>row.values.A).join('、')+'）。请先解除关联或取消勾选这些合同。本次不会删除任何记录。';return;}
    }
    d.footer.append(button('确认删除 '+rows.length+' 条',()=>save(d,{action:'batchDelete',table:key,schemaVersion:table.schemaVersion,rows:targets}),'im-danger'));
  }
  function editSelected(key){
    if(!allowed(key,'batchEdit'))return;
    const context=selectedDialog(key,'批量编辑');if(!context)return;const {d,table,rows,targets}=context;
    const linkedRows=key==='stores'&&rows.some(row=>row.constructionId);
    const note=document.createElement('p');note.className='im-banner';note.textContent='将统一修改 '+rows.length+' 条记录。仅勾选的字段会更新，未勾选的字段保留；序号和自动计算、自动匹配的字段按原规则处理。'+(linkedRows?' 选中记录包含已关联的筹建门店，合同请在筹建门店中修改。':'');d.body.append(note);
    if(key==='contracts')note.append(document.createTextNode(' 门店名称和客户状态可统一手动填写，也可恢复各自的自动判断。'));
    const fields=document.createElement('div');fields.className='im-fields';d.body.append(fields);const editors=[];
    for(const col of table.columns.filter(col=>editable(key,col.id)&&(!col.derived||col.manualAllowed)&&col.id!=='A'&&!['sequence','elapsed','customer'].includes(col.type)&&!(linkedRows&&['E','F'].includes(col.id)))){
      const field=document.createElement('div');field.className='im-field im-bulk-field';field.dataset.columnId=col.id;
      const useLabel=document.createElement('label'),use=document.createElement('input');use.type='checkbox';use.className='im-bulk-use';use.setAttribute('aria-label','批量修改：'+col.label);useLabel.className='im-bulk-field-label';useLabel.append(use,document.createTextNode(col.label));
      const editor=document.createElement('div');editor.className='im-bulk-editor';const clearLabel=document.createElement('label'),clear=document.createElement('input');clear.type='checkbox';clear.className='im-bulk-clear';clear.setAttribute('aria-label','清空：'+col.label);clearLabel.className='im-bulk-clear-label';clearLabel.append(clear,document.createTextNode('清空此字段'));
      if(col.manualAllowed){clear.setAttribute('aria-label','恢复自动判断：'+col.label);clearLabel.lastChild.textContent='恢复自动判断（各自按关联信息计算）';}
      let read,chosenContract=null;
      if(col.type==='contract'){
        const selected=document.createElement('div');selected.className='im-note';selected.textContent='尚未选择合同';const query=document.createElement('input');query.placeholder='搜索合同编号、客户姓名';query.setAttribute('aria-label','批量选择客户合同');const results=document.createElement('div');results.className='im-contract-results';
        query.oninput=async()=>{chosenContract=null;selected.textContent='请从结果中选择具体合同';results.replaceChildren();const q=query.value.toLowerCase().trim();if(!q)return;let options;try{options=await searchableContracts();}catch(e){results.textContent=e.message;return;}if(q!==query.value.toLowerCase().trim())return;const matches=options.filter(row=>[row.values.C,row.values.B].some(value=>C.text(value).toLowerCase().includes(q)));for(const row of matches.slice(0,60))results.append(button(`${row.values.C||'无编号'} · ${row.values.B||'无姓名'} · 序号 ${row.values.A}`,()=>{chosenContract=row;selected.textContent='已选：'+(row.values.C||'无编号')+' · '+(row.values.B||'无姓名');results.replaceChildren();d.dirty=true;}));if(!matches.length)results.textContent='没有匹配合同';};
        editor.append(selected,query,results);read=()=>chosenContract?.values.C||'';
      }else if(col.type==='multi'){
        const options=document.createElement('div');options.className='im-options';for(const value of col.options){const label=document.createElement('label'),input=document.createElement('input');input.type='checkbox';input.value=value;label.append(input,document.createTextNode(value));options.append(label);}editor.append(options);read=()=>[...options.querySelectorAll('input:checked')].map(input=>input.value);
      }else if(col.type==='single'){
        const select=document.createElement('select');select.setAttribute('aria-label','新值：'+col.label);select.innerHTML='<option value="">请选择</option>'+col.options.map(value=>`<option value="${esc(value)}">${esc(value)}</option>`).join('');editor.append(select);read=()=>select.value;
      }else{
        const input=document.createElement('input');input.type=col.type==='date'?'date':'text';if(col.type==='number')input.inputMode='decimal';input.setAttribute('aria-label','新值：'+col.label);input.placeholder='填写统一的新值';editor.append(input);read=()=>input.value;
      }
      const help=document.createElement('small');help.textContent=col.help||C.types[col.type];field.append(useLabel,editor,clearLabel,help);fields.append(field);
      function enabled(){clear.disabled=!use.checked;editor.querySelectorAll('input,select,button').forEach(input=>input.disabled=!use.checked||clear.checked);field.classList.toggle('im-bulk-field-active',use.checked);}
      use.onchange=clear.onchange=()=>{enabled();d.dirty=true;};enabled();editors.push({col,use,clear,read,contract:()=>chosenContract});
    }
    const review=document.createElement('div');review.className='im-bulk-review';review.hidden=true;d.body.append(review);let patch=null;
    const back=button('返回修改',()=>{patch=null;review.hidden=true;fields.hidden=false;back.hidden=true;submit.textContent='下一步：确认修改';});back.hidden=true;d.footer.append(back);
    const submit=button('下一步：确认修改',()=>{},'im-primary');submit.type='submit';d.footer.append(submit);
    d.form.onsubmit=event=>{
      event.preventDefault();if(patch){save(d,{action:'batchRecord',table:key,schemaVersion:table.schemaVersion,rows:targets,...patch});return;}
      d.error.textContent='';const values={};let contractId;
      for(const item of editors){
        const {col,use,clear,read}=item;if(!use.checked)continue;const value=clear.checked?(col.type==='multi'?[]:''):read();
        if(!clear.checked&&!C.text(value).trim()){d.error.textContent=col.label+'：请填写新值；'+(col.manualAllowed?'若要使用自动结果，请勾选“恢复自动判断”。':'若要清空，请勾选“清空此字段”。');return;}
        if(col.type==='contract'){if(!clear.checked&&!item.contract()){d.error.textContent='请选择具体客户合同';return;}contractId=clear.checked?null:item.contract().id;}
        const error=C.fieldError(col,value);if(error){d.error.textContent=col.label+'：'+error;return;}values[col.id]=value;
      }
      if(!Object.keys(values).length){d.error.textContent='请至少勾选一个需要修改的字段';return;}
      patch={values,...(contractId!==undefined?{contractId}:{})};review.replaceChildren();const heading=document.createElement('h4');heading.textContent='确认将以下内容应用到 '+rows.length+' 条记录';review.append(heading);
      const list=document.createElement('dl');list.className='im-delete-info';for(const [id,value] of Object.entries(values)){const col=table.columns.find(col=>col.id===id),title=document.createElement('dt'),description=document.createElement('dd');title.textContent=col.label;description.textContent=C.text(value)?(col.manualAllowed?'手动填写：':'')+C.text(value):col.manualAllowed?'恢复自动判断（按每条记录各自的关联信息）':'（清空）';list.append(title,description);}review.append(list);
      fields.hidden=true;review.hidden=false;back.hidden=false;submit.textContent='确认保存 '+rows.length+' 条';
    };
  }
  async function save(d,body){
    if(d.saving)return;d.saving=true;const deleting=['delete','batchDelete'].includes(body.action),batch=['batchRecord','batchDelete'].includes(body.action);d.error.textContent=deleting?'正在删除…':'正在保存…';const controls=[...d.form.querySelectorAll('button,input,select,textarea')],disabled=controls.map(x=>x.disabled);controls.forEach(x=>x.disabled=true);
    const serialized=JSON.stringify(body);if(d.lastBody!==serialized){d.requestId=requestId();d.lastBody=serialized;}body.requestId=d.requestId;
    try{const result=await api(body);data=result.data;role=result.role;if(batch)selections[body.table].clear();for(const key of Object.keys(panels))for(const id of selections[key].keys()){const row=data.tables[key].rows.find(row=>row.id===id);if(!row)selections[key].delete(id);else if(key===body.table&&id===body.id)selections[key].set(id,row.version);}d.saving=false;close(true);for(const key of Object.keys(panels))if(active(key)){render(key);const summary=document.getElementById(panels[key]).querySelector('.im-summary');summary.setAttribute('role','status');summary.textContent=(batch?'批量'+(deleting?'删除':'保存')+'成功，共 '+body.rows.length+' 条。':deleting?'删除成功。':'保存成功。')+summary.textContent;}}
    catch(e){d.error.textContent=message(e);if(e.status===401)d.error.textContent+='。请先复制未保存内容，重新登录后再录入。';}
    finally{d.saving=false;controls.forEach((x,i)=>x.disabled=disabled[i]);}
  }
  function editRecord(key,id){
    if(!allowed(key,id?'edit':'create'))return;
    const table=data.tables[key],original=id?table.rows.find(r=>r.id===id):null,draft=original?C.copy(original):{values:{},contractId:null};
    const d=modal((original?'编辑':'新增')+names[key]);if(!d)return;const schemaVersion=table.schemaVersion;const issues=original?C.warnings(data,key,original):[];
    if(issues.length){const warning=document.createElement('div');warning.className='im-banner';warning.textContent='这条历史记录有待核对项：'+issues.join('；')+'。未修改的历史值会保留。';d.body.append(warning);}
    const grid=document.createElement('div');grid.className='im-fields';d.body.append(grid);const inputs=new Map(),computed=[],overrides=[];
    function updateComputed(){for(const [col,input] of computed)input.value=col.derived&&key==='contracts'&&!original?'保存后自动匹配':col.type==='sequence'?(original?C.text(draft.values[col.id]):'保存后自动生成'):C.text(C.value(data,key,draft,col));}
    function capture(){for(const [col,read] of inputs)draft.values[col.id]=read();for(const item of overrides)item.capture();updateComputed();}
    for(const col of table.columns){
      const field=document.createElement('label');field.className='im-field';field.dataset.columnId=col.id;field.innerHTML=`<span>${esc(col.label)}${col.required?' *':''}</span>`;const v=C.value(data,key,draft,col);grid.append(field);
      if(!editable(key,col.id)){const input=document.createElement('input');input.value=C.text(v);input.readOnly=true;field.append(input);continue;}
      if(col.derived&&col.manualAllowed){
        field.dataset.columnId=col.id;
        const mode=document.createElement('select'),input=document.createElement('input'),hint=document.createElement('small');
        mode.setAttribute('aria-label',col.label+'录入方式');mode.innerHTML='<option value="auto">自动判断</option><option value="manual">手动填写</option>';
        const existing=draft.values[col.id];let manual=typeof existing==='string'&&existing.trim()?existing:'',touched=false;
        const automatic=original?C.text(original.contractSummary?.[col.id==='AC'?'storeName':'status']||'未匹配'):'保存后自动匹配';
        mode.value=manual?'manual':'auto';input.setAttribute('aria-label',col.label);input.maxLength=20000;input.placeholder='请输入'+col.label;
        function display(){input.readOnly=mode.value==='auto';input.value=input.readOnly?automatic:manual;hint.textContent=mode.value==='manual'?'当前自动判断：'+automatic+'。切换为“自动判断”可恢复。':'按已保存的关联信息判断，保存后更新。';}
        mode.onchange=()=>{if(!input.readOnly)manual=input.value;touched=true;display();capture();d.dirty=true;};input.oninput=()=>{manual=input.value;capture();d.dirty=true;};
        overrides.push({col,capture(){if(mode.value==='manual')draft.values[col.id]=input.value;else if(touched)draft.values[col.id]='';},validate(){return mode.value==='manual'&&!input.value.trim()?col.label+'：请填写手动内容，或切换为“自动判断”。':'';}});
        field.append(mode,input,hint);display();
      }
      else if(col.derived||(['sequence','elapsed','customer'].includes(col.type)&&!(col.id==='A'&&original?.manualSequence))||(original?.constructionId&&['E','F'].includes(col.id))){const input=document.createElement('input');input.readOnly=true;field.append(input);computed.push([col,input]);}
      else if(col.type==='contract'){
        field.classList.add('im-full');const selected=document.createElement('div');selected.className='im-note';const query=document.createElement('input');query.placeholder='搜索合同编号、客户姓名或签约日期';query.setAttribute('aria-label','搜索客户合同');const results=document.createElement('div');results.className='im-contract-results';
        function choose(row){draft.contractId=row?.id||null;draft.values[col.id]=row?.values.C||'';selected.textContent=row?`已选：${row.values.C||'无编号'} · ${row.values.B||'无姓名'} · ${row.values.E||'无签约日期'}`:'未选择合同';query.value='';results.replaceChildren();d.dirty=true;updateComputed();}
        selected.textContent=draft.contractId?'已关联：'+C.text(v)+' · '+(data.tables.contracts.rows.find(r=>r.id===draft.contractId)?.values.B||''):'原合同编号：'+(C.text(v)||'空')+'（未关联）';
        query.oninput=async()=>{const q=query.value.toLowerCase().trim();results.replaceChildren();if(!q)return;let options;try{options=await searchableContracts();}catch(e){results.textContent=e.message;return;}if(q!==query.value.toLowerCase().trim())return;const matches=options.filter(r=>[r.values.C,r.values.B,r.values.E].some(v=>String(v||'').toLowerCase().includes(q)));for(const row of matches.slice(0,60))results.append(button(`${row.values.C||'无编号'} · ${row.values.B||'无姓名'} · ${row.values.E||'无签约日期'} · 序号 ${row.values.A}`,()=>choose(row)));if(!matches.length)results.textContent='没有匹配的合同，请先在签约信息中保存客户记录';else if(matches.length>60){const hint=document.createElement('div');hint.textContent='匹配较多，请输入更完整的编号或姓名';results.append(hint);}};
        field.append(selected,query,results,button('清除合同选择',()=>choose(null)));inputs.set(col,()=>draft.values[col.id]||'');
      }else if(col.type==='multi'){
        const options=document.createElement('div');options.className='im-options';const existing=Array.isArray(v)?v:v?[C.text(v)]:[];for(const option of [...new Set([...col.options,...existing])]){const label=document.createElement('label'),input=document.createElement('input');input.type='checkbox';input.value=option;input.checked=existing.includes(option);label.append(input,document.createTextNode(option+(col.options.includes(option)?'':'（历史值）')));options.append(label);}
        let touched=false;options.onchange=()=>{touched=true;capture();};field.append(options);inputs.set(col,()=>!touched&&original?v:[...options.querySelectorAll('input:checked')].map(x=>x.value));
      }else if(col.type==='single'){
        const select=document.createElement('select');select.innerHTML='<option value="">请选择</option>'+[...new Set([...col.options,...(v?[C.text(v)]:[])])].map(x=>`<option value="${esc(x)}">${esc(x)}${col.options.includes(x)?'':'（历史值）'}</option>`).join('');select.value=C.text(v);field.append(select);inputs.set(col,()=>select.value);select.onchange=capture;
      }else{
        const multiline=col.type==='text'&&(C.text(v).includes('\n')||C.text(v).length>100),input=document.createElement(multiline?'textarea':'input');if(!multiline)input.type=col.type==='date'&&(!v||C.day(v)!==null)?'date':'text';if(col.type==='number')input.inputMode='decimal';input.value=C.text(v);if(col.type==='date')input.placeholder='YYYY-MM-DD';field.append(input);inputs.set(col,()=>input.value);input.oninput=capture;
      }
      const help=document.createElement('small');help.textContent=original?.manualSequence&&col.id==='A'?'手动填写序号，系统不会自动编号':original?.constructionId&&['E','F'].includes(col.id)?'已关联筹建门店，合同请在筹建门店中修改':col.help||C.types[col.type];field.append(help);
    }
    updateComputed();const submit=button('保存',()=>{} ,'im-primary');submit.type='submit';d.footer.append(submit);d.form.onsubmit=e=>{e.preventDefault();capture();const error=overrides.map(item=>item.validate()).find(Boolean);if(error){d.error.textContent=error;return;}save(d,{action:'record',table:key,schemaVersion,id:original?.id,version:original?.version,values:Object.fromEntries(Object.entries(draft.values).filter(([k])=>editable(key,k))),...(key==='stores'&&editable(key,'E')?{contractId:draft.contractId}:{})});};
  }
  function editSchema(key){
    if(!allowed(key,'schema'))return;const table=data.tables[key],d=modal('列设置 · '+names[key],true);if(!d)return;const version=table.schemaVersion;
    d.body.innerHTML='<div class="im-banner">修改规则后保留已有内容，不符合新规则的历史值会标记待核对。此处仅影响本模块。</div><div class="im-rule-fields"><label class="im-field"><span>选择列</span><select id="im-column"></select></label><label class="im-field"><span>填写类型</span><select id="im-type"></select></label><label><input id="im-required" type="checkbox"> 必填</label><label class="im-field" id="im-option-field"><span>选项（每行一个）</span><textarea id="im-options"></textarea></label><div id="im-date-sources"><label class="im-field"><span>开始日期列</span><select id="im-start"></select></label><label class="im-field"><span>结束日期列</span><select id="im-end"></select></label></div><label class="im-field"><span>填写说明</span><textarea id="im-help"></textarea></label></div>';
    const find=id=>d.body.querySelector('#im-'+id),select=find('column');select.innerHTML=table.columns.filter(c=>!c.derived).map(c=>`<option value="${c.id}">${esc(c.label)}</option>`).join('');let selected=select.value;
    function typeVisibility(){find('option-field').hidden=!['single','multi'].includes(find('type').value);find('date-sources').hidden=find('type').value!=='elapsed';}
    function load(){const c=table.columns.find(c=>c.id===select.value);find('type').innerHTML=Object.entries(C.types).filter(([t])=>t==='sequence'?c.id==='A':t==='contract'?key==='stores'&&c.id==='E':t==='customer'?key==='stores'&&c.id==='F':true).map(([t,label])=>`<option value="${t}">${label}</option>`).join('');find('type').value=c.type;find('required').checked=c.required;find('options').value=c.options.join('\n');find('help').value=c.help||'';for(const id of ['start','end']){find(id).innerHTML='<option value="">请选择</option>'+table.columns.filter(x=>x.type==='date'&&x.id!==c.id).map(x=>`<option value="${x.id}">${esc(x.label)}</option>`).join('');find(id).value=c[id]||'';}typeVisibility();}
    select.onchange=()=>{if(d.dirty&&!confirm('切换列会放弃尚未保存的规则，继续吗？')){select.value=selected;return;}selected=select.value;load();d.dirty=false;};find('type').onchange=typeVisibility;load();
    const submit=button('保存规则',()=>{},'im-primary');submit.type='submit';d.footer.append(submit);d.form.onsubmit=e=>{e.preventDefault();const column={id:select.value,type:find('type').value,required:find('required').checked,options:find('options').value.split('\n').map(x=>x.trim()).filter(Boolean),help:find('help').value,start:find('start').value,end:find('end').value};save(d,{action:'schema',table:key,schemaVersion:version,column});};
  }
  function editFilter(key,col){
    const d=modal('筛选 · '+col.label,true);if(!d)return;const f=states[key].filters[col.id]||{};
    d.body.innerHTML='<div class="im-rule-fields"><label class="im-field"><span>包含文字</span><input id="im-f-query"></label><label class="im-field"><span>空值条件</span><select id="im-f-blank"><option value="">全部</option><option value="empty">仅空值</option><option value="filled">仅非空值</option></select></label><div id="im-range"></div><label class="im-field"><span>查找选项</span><input id="im-value-search" placeholder="缩小下面的选项列表"></label><div><button type="button" class="im-btn" id="im-clear-exact">取消所有勾选</button><span class="im-note"> 不勾选时不限制取值</span></div><div class="im-options" id="im-values"></div></div>';
    const query=d.body.querySelector('#im-f-query'),blank=d.body.querySelector('#im-f-blank');query.value=f.query||'';blank.value=f.blank||'';
    if(['date','number','elapsed','sequence'].includes(col.type)){const range=d.body.querySelector('#im-range');range.innerHTML=`<label class="im-field"><span>范围（含边界）</span><input id="im-min" type="${col.type==='date'?'date':'number'}" placeholder="最小值"><input id="im-max" type="${col.type==='date'?'date':'number'}" placeholder="最大值"></label>`;range.querySelector('#im-min').value=f.min||'';range.querySelector('#im-max').value=f.max||'';}
    const values=[...new Set([...data.tables[key].rows.map(r=>C.text(C.value(data,key,r,col))),...(f.exact||[])])].sort((a,b)=>a.localeCompare(b,'zh-CN',{numeric:true})),options=d.body.querySelector('#im-values'),countsByValue=new Map();
    for(const v of values){const label=document.createElement('label'),input=document.createElement('input'),name=document.createElement('span'),count=document.createElement('span');input.type='checkbox';input.value=v;input.checked=f.exact?.includes(v)||false;name.textContent=v||'（空值）';label.dataset.filterValue=name.textContent.toLocaleLowerCase();count.className='im-filter-count';label.append(input,name,count);options.append(label);countsByValue.set(v,count);}
    const hint=document.createElement('small');hint.className='im-note';hint.textContent='数量按当前搜索、其他列及上方条件统计，不受分页限制。';options.before(hint);
    function updateCounts(){
      // Exclude this column's checked values so alternative choices keep useful counts.
      const draft={query:query.value,min:d.body.querySelector('#im-min')?.value||'',max:d.body.querySelector('#im-max')?.value||'',blank:'',exact:[]};
      const rows=C.filterRows(data,key,{...states[key],sort:null,filters:{...states[key].filters,[col.id]:draft}}),counts=new Map();let empty=0;
      for(const row of rows){const v=C.text(C.value(data,key,row,col)),isEmpty=!v.trim();if(isEmpty)empty++;if(blank.value==='empty'&&!isEmpty||blank.value==='filled'&&isEmpty)continue;counts.set(v,(counts.get(v)||0)+1);}
      for(const [v,label] of countsByValue)label.textContent='（'+(counts.get(v)||0)+'条）';
      const blankCounts={'':rows.length,empty,filled:rows.length-empty},blankNames={'':'全部',empty:'仅空值',filled:'仅非空值'};
      for(const option of blank.querySelectorAll('option'))option.textContent=blankNames[option.value]+'（'+blankCounts[option.value]+'条）';
    }
    query.oninput=blank.onchange=updateCounts;for(const input of d.body.querySelectorAll('#im-min,#im-max'))input.oninput=updateCounts;updateCounts();
    d.body.querySelector('#im-clear-exact').onclick=()=>options.querySelectorAll('input').forEach(x=>x.checked=false);
    d.body.querySelector('#im-value-search').oninput=e=>options.querySelectorAll('label').forEach(l=>l.hidden=!l.dataset.filterValue.includes(e.target.value.toLocaleLowerCase()));
    d.footer.append(button('清除此列筛选',()=>{selections[key].clear();delete states[key].filters[col.id];close(true);drawRows(key);}));
    const submit=button('应用筛选',()=>{},'im-primary');submit.type='submit';d.footer.append(submit);d.form.onsubmit=e=>{e.preventDefault();const f={query:query.value,blank:blank.value,exact:[...options.querySelectorAll('input:checked')].map(x=>x.value),min:d.body.querySelector('#im-min')?.value||'',max:d.body.querySelector('#im-max')?.value||''};if(f.min&&f.max&&Number(col.type==='date'?C.day(f.min):f.min)>Number(col.type==='date'?C.day(f.max):f.max)){d.error.textContent='范围下限不能大于上限';return;}selections[key].clear();if(f.query||f.blank||f.exact.length||f.min||f.max)states[key].filters[col.id]=f;else delete states[key].filters[col.id];close(true);drawRows(key);};
  }
  async function reload(key){
    if(loading)return;loading=true;const stamp=generation;
    try{const result=await api();if(stamp!==generation)return;data=result.data;role=result.role;render(currentKey||key);}
    catch(e){if(stamp!==generation)return;key=currentKey||key;if(key==='contracts'&&monthlyVisible()){monthlyError(e);return;}captureView(key);const root=document.getElementById(panels[key]);root.classList.add('im-root');root.innerHTML='<div class="im-summary">'+esc(message(e))+'</div>';if(e.status===401)root.append(button('重新登录',()=>showLoginModal()));else root.append(button('重试',()=>reload(key)));}
    finally{loading=false;}
  }
  function rememberTab(tab){writePreference('independent_last_tab',['contract','storeinfo'].includes(tab)?tab:null);}
  window.IndependentUI={
    hasUnsavedChanges:()=>!!(dialog?.dirty||dialog?.saving),
    resume:()=>{if(dialog)return;if(currentKey)reload(currentKey);else window.IndependentUI.restoreTab();},
    openContractDashboard:()=>{currentKey='contracts';if(data)renderMonthly();else if(monthlyPanel())monthlyPanel().innerHTML='<div class="im-summary" role="status">正在加载月度签约数据…</div>';reload('contracts');},
    revealGeneratedStore:id=>{if(typeof id==='string')writePreference('independent_new_store',id);},
    open:key=>{const wasCurrent=currentKey===key;currentKey=key;if(data)render(key,wasCurrent);reload(key);},
    beforeTabSwitch:tab=>{captureVisible();currentKey=null;rememberTab(tab);},
    beforeSubTab:(key,tab)=>{captureView(key);currentKey=null;rememberTab(tab==='detail'?(key==='contracts'?'contract':'storeinfo'):null);},
    restoreTab:()=>{const tab=readPreference('independent_last_tab');if(['contract','storeinfo'].includes(tab))window.switchTab?.(tab);},
    reset:()=>{generation++;data=null;role='';currentKey=null;loading=false;disposeMonthly();monthlyPanel()?.replaceChildren();monthlyMode='nonChannel';monthlyStatus='all';monthlySource='all';monthlyRecruiter='all';sessionStorage.removeItem('independent_token');sessionStorage.removeItem('independent_last_tab');sessionStorage.removeItem('independent_new_store');restoring.clear();if(dialog){dialog.saving=false;close(true);}for(const key of Object.keys(panels)){document.getElementById(panels[key])?.replaceChildren();frozenObservers[key]?.disconnect();delete frozenObservers[key];sessionStorage.removeItem('independent_frozen_'+key);sessionStorage.removeItem('independent_view_'+key);selections[key].clear();states[key]=freshState();}}
  };
  document.addEventListener('click',e=>{for(const picker of document.querySelectorAll('.im-monthly-filter[open]'))if(!picker.contains(e.target))picker.open=false;});
  window.addEventListener('resize',()=>{if(monthlyVisible())monthlyChart?.resize();});
  window.addEventListener('scroll',()=>{if(!dialog)captureVisible();},{passive:true});
  window.addEventListener('pagehide',captureVisible);
  setInterval(async()=>{if(dialog||loading||!data||!(window.SessionAuth?window.SessionAuth.isAuthenticated():sessionStorage.getItem('independent_token')))return;const key=Object.keys(panels).find(active);if(!key)return;const stamp=generation;try{const r=await api();if(stamp===generation&&(r.data.revision!==data.revision||r.data.associationRevision!==data.associationRevision)){data=r.data;role=r.role;render(key);}}catch(e){if(e.status===401||e.status===403){if(e.status===401)window.SessionAuth?.requireLogin();else reload(key);}}},15000);
})();
