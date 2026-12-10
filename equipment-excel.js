(function(root,factory){if(typeof module==='object'&&module.exports)module.exports=factory(require('./equipment-import'));else root.EquipmentExcel=factory(root.EquipmentImport);})(typeof globalThis!=='undefined'?globalThis:this,function(I){
  'use strict';
  const text=v=>String(v??'').normalize('NFKC').replace(/\s/g,'');
  const blank=c=>!c||c.v===undefined||c.v===null||String(c.v).trim()==='';
  function amount(cell){
    if(blank(cell)||cell.t==='e')return null;
    if(typeof cell.v==='number'){if(!Number.isFinite(cell.v)||cell.v<0||cell.v>100000000)return null;return Math.round(cell.v*100);}
    return I.money(cell.v);
  }
  function parseWorkbook(book,X){
    const candidates=[];
    for(const name of book.SheetNames){
      if(book.Workbook?.Sheets?.find(s=>s.name===name)?.Hidden)continue;
      const sheet=book.Sheets[name];if(!sheet?.['!ref'])continue;
      const range=X.utils.decode_range(sheet['!ref']);
      for(let r=range.s.r;r<=Math.min(range.e.r,49);r++){
        if(text(sheet['G'+(r+1)]?.v)!=='数量')continue;
        let nameColumn=null;for(let c=0;c<=Math.min(range.e.c,50);c++)if(text(sheet[X.utils.encode_cell({r,c})]?.v)==='设备名称'){nameColumn=c;break;}
        if(nameColumn!==null&&/^成本合计(?:\(元\))?$/.test(text(sheet['N'+(r+1)]?.v)))candidates.push({name,sheet,range,header:r,nameColumn});
      }
    }
    if(!candidates.length)throw Error('未找到设备清单表头。请确认 G 列是“数量”、N 列是“成本合计”，并包含“设备名称”列');
    if(candidates.length!==1)throw Error('文件中有多份设备清单，请每次保留一家门店的清单后导入');
    const {name,sheet,range,header,nameColumn}=candidates[0],rows=[],warnings=[];
    if(range.e.r-header>10000)throw Error('表格超过 10000 行，请只保留设备清单后导入');
    const headerMap=new Map();for(let c=0;c<=Math.min(range.e.c,100);c++)headerMap.set(text(sheet[X.utils.encode_cell({r:header,c})]?.v),c);
    const supplierColumn=['供应商','供应商信息','供应商名称'].map(s=>headerMap.get(s)).find(c=>c!==undefined);
    let hiddenRows=0,skippedRows=0,documentName='',totalCents=null;
    for(let r=0;r<header;r++){
      const v=sheet[X.utils.encode_cell({r,c:nameColumn})]?.v;if(v&&text(v).includes('设备清单')){documentName=text(v).replace(/[-—–·]?设备清单.*$/,'');break;}
    }
    for(let r=header+1;r<=range.e.r;r++){
      const line=r+1,device=text(sheet[X.utils.encode_cell({r,c:nameColumn})]?.v);
      if(/^(合计|总计|总金额)$/.test(device)){totalCents=amount(sheet['J'+line]);break;}
      if(sheet['!rows']?.[r]?.hidden){hiddenRows++;continue;}
      if(!device)continue;
      const q=sheet['G'+line],quantityText=blank(q)?'':String(q.v),quantity=q?.t==='e'?null:I.quantity(quantityText);
      if(!quantityText.trim()||quantity===0){skippedRows++;continue;}
      const cost=sheet['N'+line];let costTotalCents=amount(cost);
      // A cached G*H zero caused by an empty operand is missing cost, not a free purchase.
      // H is inspected only for missing input here; all imported amounts come from N.
      const multiplication=cost?.f?.replace(/\$/g,'').match(/^([A-Z]+\d+)\s*\*\s*([A-Z]+\d+)$/i);
      if(costTotalCents===0&&multiplication&&multiplication.slice(1).some(ref=>blank(sheet[ref.toUpperCase()])))costTotalCents=null;
      const amountCents=amount(sheet['J'+line]),quoteUnitCents=amount(sheet['I'+line]);
      rows.push({sheet:name,row:line,name:device,quantityText,quantity,costTotalCents,costMissing:costTotalCents===null,amountCents,amountText:amountCents===null?'':String(amountCents/100),quoteUnitCents,purchase:String(sheet['K'+line]?.v||''),supplier:supplierColumn===undefined?'':String(sheet[X.utils.encode_cell({r,c:supplierColumn})]?.v||'')});
      if(rows.length>500)throw Error('有效设备项目超过 500 项，请拆分后导入');
    }
    if(!rows.length)throw Error('筛选后没有可导入的设备，请确认可见行的 G 列数量大于 0');
    const missing=rows.filter(r=>r.costMissing).length;
    if(missing)warnings.push(missing+' 项未提供有效的 N 列成本合计，已放入未导入项目。需要导入时勾选，并在设备明细中补充成本；不会使用模板成本代替。');
    return {sourceKind:'xlsx',fullList:true,rows,warnings,documentName,totalCents,sumCents:rows.reduce((n,r)=>n+(r.amountCents||0),0),costSumCents:rows.reduce((n,r)=>n+(r.costTotalCents||0),0),hiddenRows,skippedRows};
  }
  function read(bytes,X){
    if(bytes instanceof ArrayBuffer)bytes=new Uint8Array(bytes);
    if(bytes.byteLength>50*1024*1024)throw Error('Excel 文件不能超过 50 MB');
    if(bytes[0]!==0x50||bytes[1]!==0x4b)throw Error('不是有效的 XLSX 文件，请重新另存为 .xlsx 后导入');
    let book;try{book=X.read(bytes,{type:'array',cellStyles:true,cellFormula:true,cellHTML:false,bookVBA:false});}catch(_){throw Error('无法读取 Excel，请确认文件未加密且已完整下载');}
    return parseWorkbook(book,X);
  }
  return {read,parseWorkbook};
});
