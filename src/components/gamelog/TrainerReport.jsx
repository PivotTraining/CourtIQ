"use client";
import { useEffect, useState } from 'react';
import { COURT_ZONES } from '@/lib/constants';
import { buildTrainerReport, trainerReportLines } from '@/lib/trainerReport.mjs';
import { downloadBlob } from '@/lib/browserDownload.mjs';

const button={minHeight:44,border:'1px solid var(--color-border)',borderRadius:10,padding:'8px 12px',background:'var(--color-muted)',color:'var(--color-text)',fontWeight:800,cursor:'pointer'};
export default function TrainerReport({playerName='Player',sessions=[]}){
  const [open,setOpen]=useState(false),[prepared,setPrepared]=useState(null),[notice,setNotice]=useState('');
  const report=buildTrainerReport(sessions,COURT_ZONES);
  const lines=trainerReportLines(report);
  const fingerprint=JSON.stringify([playerName,lines]);
  const filename='CourtIQ_Trainer_Report.pdf';
  useEffect(()=>{
    if(!open||!report.games)return;
    let alive=true;
    setPrepared(null);setNotice('');
    (async()=>{
      try{
        const {jsPDF}=await import('jspdf');
        const doc=new jsPDF({unit:'mm',format:'a4'});
        const safe=s=>String(s).replace(/[\r\n]+/g,' ').replace(/[—–]/g,'-').replace(/[’‘]/g,"'");
        let y=18;
        const write=(value,bold=false)=>{
          doc.setFont('helvetica',bold?'bold':'normal');
          doc.setFontSize(bold?12:10);
          doc.setTextColor(bold?26:55,bold?29:65,bold?46:81);
          for(const line of doc.splitTextToSize(safe(value),180)){
            if(y>278){doc.addPage();y=18;}
            doc.text(line,15,y);y+=5.5;
          }
          y+=2;
        };
        doc.setFontSize(22);doc.setTextColor(220,75,29);doc.text('CourtIQ | Trainer Report',15,y);y+=12;
        write(playerName||'Player',true);
        for(const line of lines)write(line,/^[A-Z &]+$/.test(line)||/^\d\./.test(line));
        if(alive)setPrepared({fingerprint,blob:doc.output('blob')});
      }catch{if(alive)setNotice('PDF could not be prepared. You can still copy the report text.');}
    })();
    return()=>{alive=false;};
  },[open,fingerprint]);
  const ready=prepared?.fingerprint===fingerprint?prepared:null;
  async function share(){
    if(!ready)return;
    try{
      const file=new File([ready.blob],filename,{type:'application/pdf'});
      if(navigator.share&&navigator.canShare?.({files:[file]})){
        await navigator.share({title:'CourtIQ trainer report',files:[file]});
        setNotice('Share sheet completed. Confirm receipt with your trainer.');
      }else{
        downloadBlob(ready.blob,filename);setNotice('PDF download started. Attach it to a private email or message.');
      }
    }catch(e){if(e?.name!=='AbortError')setNotice('Sharing unavailable. Use Download PDF to attach it yourself.');}
  }
  return <section aria-label="Trainer development report" style={{padding:14,border:'1px solid var(--color-border)',borderRadius:14,background:'var(--color-card)'}}>
    <strong style={{fontSize:15}}>Trainer development report</strong>
    <p style={{fontSize:12,color:'var(--color-text-sec)',margin:'6px 0 10px'}}>All saved games for this player, across teams and dates. Share recorded strengths, development priorities and drills privately with a trainer.</p>
    <button type="button" style={button} aria-expanded={open} disabled={!report.games} onClick={()=>setOpen(v=>!v)}>{open?'Hide trainer report':'View trainer report'} · {report.games} games</button>
    {!report.games&&<p style={{fontSize:12}}>Save a game to start your report.</p>}
    {open&&report.games>0&&<>
      <div style={{margin:'12px 0',fontSize:12,lineHeight:1.5,overflowWrap:'anywhere'}}>
        <strong>{playerName||'Player'}</strong>
        {lines.map((line,i)=>/^[A-Z &]+$/.test(line)?<h3 key={i} style={{fontSize:12,margin:'12px 0 4px'}}>{line}</h3>:<p key={i} style={{margin:'4px 0'}}>{line}</p>)}
      </div>
      <p style={{fontSize:11,color:'var(--color-text-sec)'}}>Only share with your player’s authorized trainer. This PDF includes player name and game statistics, but no account identifiers or contact information.</p>
      <div style={{display:'flex',flexWrap:'wrap',gap:8}}>
        <button type="button" style={button} disabled={!ready} onClick={share}>Share with trainer</button>
        <button type="button" style={button} disabled={!ready} onClick={()=>{try{downloadBlob(ready.blob,filename);setNotice('PDF download started.');}catch{setNotice('Download failed. Try sharing or copying text.');}}}>Download PDF</button>
        <button type="button" style={button} onClick={async()=>{try{await navigator.clipboard.writeText(['CourtIQ trainer report',playerName,...lines].join('\n'));setNotice('Report copied.');}catch{setNotice('Clipboard unavailable. Select and copy the report above.');}}}>Copy report</button>
      </div>
      <p role="status" style={{fontSize:12}}>{notice||(!ready?'Preparing PDF…':'PDF ready to share.')}</p>
    </>}
  </section>;
}
