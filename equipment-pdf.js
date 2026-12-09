(function(root,factory){if(typeof module==='object'&&module.exports)module.exports=factory(require('./equipment-import'));else root.EquipmentPDF=factory(root.EquipmentImport);})(typeof globalThis!=='undefined'?globalThis:this,function(I){
  'use strict';
  async function read(data,pdfjs,options={}){
    if(!(data instanceof Uint8Array)||!data.length||data.length>20*1024*1024)throw Error('请使用不超过 20 MB 的 PDF 文件');
    if(!String.fromCharCode(...data.slice(0,1024)).includes('%PDF-'))throw Error('文件不是有效的 PDF，请重新选择');
    let task,timer,abort;const signal=options.signal;
    try{
      const stopped=new Promise((_,reject)=>{abort=()=>reject(Error('已取消读取'));timer=setTimeout(()=>reject(Error('读取超时，请使用更小的设备清单 PDF')),45000);signal?.addEventListener('abort',abort,{once:true});});
      task=pdfjs.getDocument({data,isEvalSupported:false,useSystemFonts:true,useWasm:false,isImageDecoderSupported:false,cMapUrl:options.cMapUrl,cMapPacked:true,stopAtErrors:true});
      task.onPassword=()=>{task.destroy().catch(()=>{});};
      const work=async()=>{
        if(signal?.aborted)throw Error('已取消读取');const doc=await task.promise;if(doc.numPages>30)throw Error('最多支持 30 页，请拆分清单后导入');
        const pages=[];let chars=0;
        for(let n=1;n<=doc.numPages;n++){
          if(signal?.aborted)throw Error('已取消读取');options.onProgress?.(n,doc.numPages);
          const page=await doc.getPage(n),viewport=page.getViewport({scale:1}),content=await page.getTextContent();
          const items=content.items.filter(x=>x.str?.trim()).map(x=>{const t=pdfjs.Util.transform(viewport.transform,x.transform);chars+=x.str.length;return {text:x.str,x:t[4],y:t[5],w:x.width,h:x.height};});
          if(chars>250000||items.length>20000)throw Error('文件内容过多，请拆分后导入');pages.push({width:viewport.width,height:viewport.height,items});page.cleanup();
        }
        return I.parsePages(pages);
      };
      return await Promise.race([work(),stopped]);
    }catch(e){
      if(e.name==='PasswordException'||/password|destroyed/i.test(e.message)&&!signal?.aborted)throw Error('暂不支持加密 PDF，请先取消文件密码后导入');
      if(e.name==='InvalidPDFException'||e.name==='UnknownErrorException')throw Error('PDF 无法读取或内容不完整，请重新导出文件');throw e;
    }finally{clearTimeout(timer);signal?.removeEventListener('abort',abort);if(task)await task.destroy().catch(()=>{});}
  }
  return {read};
});
