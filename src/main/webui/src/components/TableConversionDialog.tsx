import { Button, Input, Checkbox } from './DesignSystem';
import { useEffect, useRef, useState } from 'react';
import { useI18n } from '../i18n';
import { downloadBytes } from '../lib/download';
import { AppError, errorText } from '../lib/errors';
import { sourceHasFields } from '../lib/forms';
import { pageGeom } from '../lib/geometry';
import { pdfjs } from '../lib/pdfjs';
import { detectTables, tableRows, csv, xlsx, safeTableSourceText, safeTableOperators, rulingLines, type DetectedTable } from '../lib/tableConversion';
import { headerMerges } from '../lib/tableLayout';
import { textRunBounds, type TextFragment } from '../lib/textConversion';
import type { Doc, Sources } from '../lib/types';
import { WorkflowShell } from './WorkflowShell';
import { formatBytes } from '../lib/compress';

export default function TableConversionDialog({doc,sources,onClose}:{doc:Doc; sources:Sources; onClose:()=>void}) {
  const {t,lang}=useI18n(); const x=t.tableConversion;
  const [tables,setTables]=useState<DetectedTable[]>([]); const [selected,setSelected]=useState<number[]>([]); const [busy,setBusy]=useState(false); const [status,setStatus]=useState(''); const [error,setError]=useState(''); const [done,setDone]=useState(false); const cancelled=useRef(false);
  const controller=useRef<AbortController | null>(null); const [wasCancelled,setWasCancelled]=useState(false);
  const [result,setResult]=useState<{bytes:Uint8Array;name:string;mime:string}|null>(null);
  useEffect(()=>()=>controller.current?.abort(),[]);
  const cancel=()=>{cancelled.current=true;controller.current?.abort();};
  const close=()=>{if(busy&&!window.confirm(t.workflow.confirmCancel))return;cancel();onClose();};
  const run=async()=>{ cancelled.current=false; const abort=new AbortController(); controller.current=abort; setWasCancelled(false); setBusy(true); setError(''); setTables([]); setSelected([]); setDone(false); let skipped=0;
    try { const found:DetectedTable[]=[];
      for (const [i,page] of doc.pages.entries()) { if(abort.signal.aborted) return; setStatus(x.progress(i+1,doc.pages.length));
        if(page.src===null || sourceHasFields(sources.get(page.src))) { skipped++; continue; }
        let read=false;
        const fragments=await safeTableSourceText(doc,page,sources,async()=>{ read=true; const pg=await sources.get(page.src!)!.pdf!.getPage(page.index+1); const g=pageGeom(page,sources); const vp=pg.getViewport({scale:1,rotation:g.rotation});
          const annotations=await pg.getAnnotations(); const ops=await pg.getOperatorList(); const names=new Map(Object.entries(pdfjs.OPS).map(([name,value])=>[value,name]));
          if(annotations.some(a=>a.subtype!=='Link') || !safeTableOperators(ops.fnArray.map(op=>names.get(op)??''),ops.argsArray as unknown[][],[pdfjs.OPS.stroke,pdfjs.OPS.closeStroke])) { read=false; return []; }
          const content=await pg.getTextContent(); const items:TextFragment[]=content.items.flatMap(item=>{ if(!('str' in item)||!item.str.trim()) return []; const {x:px,y,w,h}=textRunBounds(item.transform,Math.abs(item.width),vp); if(px<0||y<0||px+w>vp.width||y+h>vp.height) return []; return [{text:item.str,x:px,y,w,h}]; });
          if (items.length) items[0].rules = rulingLines(ops.fnArray.map(op=>names.get(op)??''),ops.argsArray as unknown[][],vp);
          if(items.some((a,j)=>items.slice(j+1).some(b=>a.x<b.x+b.w&&b.x<a.x+a.w&&a.y<b.y+b.h&&b.y<a.y+a.h))) {read=false; return [];} return items;
        });
        if(!read) skipped++; else found.push(...detectTables(fragments,i+1,fragments.flatMap(f=>f.rules??[])));
      }
      if(!cancelled.current){setTables(found);setSelected(found.map((_,i)=>i));setStatus(x.finished(found.length,skipped));setDone(true);}
    } catch(e){if(!cancelled.current)setError(errorText(e instanceof AppError?e:new AppError(t=>t.tableConversion.failed),t));} finally {setBusy(false);if(abort.signal.aborted)setWasCancelled(true);}
  };
  const download=(format:'csv'|'xlsx')=>{try {const rows=selected.map(i=>tableRows(tables[i])); const bytes=format==='csv'?new TextEncoder().encode(csv(rows)):xlsx(rows,lang,selected.map(i=>headerMerges(tables[i]))); setResult({bytes,name:`tables.${format}`,mime:format==='csv'?'text/csv;charset=utf-8':'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'});}catch(e){setError(errorText(e instanceof AppError?e:new AppError(t=>t.tableConversion.failed),t));}};
  if(result)return <WorkflowShell state="completed" title={t.workflow.completed} onClose={onClose} footer={<><Button onClick={()=>{setResult(null);setDone(false);setTables([]);setSelected([]);}}>{t.workflow.another}</Button><Button className="primary" onClick={()=>downloadBytes(result.bytes,result.name,result.mime)}>{t.workflow.download}</Button></>}><p>{result.name} · {formatBytes(result.bytes.length,lang==='pt'?'pt-PT':'en')}</p><p>{t.workflow.nextAction}</p></WorkflowShell>;
  return <WorkflowShell title={x.title} state={busy?'processing':wasCancelled?'cancelled':error?'failed':'idle'} onClose={close} footer={<><Button onClick={busy?cancel:close}>{busy?t.common.cancel:t.common.close}</Button><Button disabled={busy} onClick={()=>void run()}>{x.start}</Button><Button disabled={busy||!selected.length} onClick={()=>download('csv')}>{x.csv}</Button><Button className="primary" disabled={busy||!selected.length} onClick={()=>download('xlsx')}>{x.xlsx}</Button></>}>
    <p>{x.description}</p><p className="notice">{x.warning}</p><p role="status">{wasCancelled?t.workflow.cancelled:status}</p>{error&&<p role="alert">{error}</p>}{done&&!tables.length&&<p>{x.none}</p>}
    {tables.map((table,i)=><section key={i} style={{margin:'1em 0',overflowX:'auto'}}><label><Checkbox checked={selected.includes(i)} onChange={e=>setSelected(s=>e.target.checked?[...s,i].sort((a,b)=>a-b):s.filter(n=>n!==i))}/>{x.table(i+1,table.page)}</label><p>{x.boundaries}</p>{table.boundaries.map((boundary,j)=><span key={j}><label>{x.boundary(j+1)} <Input type="number" step="1" value={boundary} onChange={e=>{const value=Number(e.target.value); if(!Number.isFinite(value))return;setTables(ts=>ts.map((v,k)=>k===i?{...v,boundaries:v.boundaries.map((b,n)=>n===j?value:b)}:v));}} /> </label><Button type="button" onClick={()=>setTables(ts=>ts.map((v,k)=>k===i?{...v,boundaries:v.boundaries.filter((_,n)=>n!==j)}:v))} aria-label={x.removeBoundary(j+1)}>{x.remove}</Button></span>)}<Button type="button" onClick={()=>setTables(ts=>ts.map((v,k)=>k===i?{...v,boundaries:[...v.boundaries, Math.round((Math.min(...v.fragments.map(f=>f.x))+Math.max(...v.fragments.map(f=>f.x+f.w)))/2)]}:v))}>{x.addBoundary}</Button><table><tbody>{tableRows(table).map((row,r)=><tr key={r}>{row.map((cell,c)=><td key={c} style={{border:'1px solid var(--border)',padding:4}}>{cell}</td>)}</tr>)}</tbody></table></section>)}
  </WorkflowShell>;
}
