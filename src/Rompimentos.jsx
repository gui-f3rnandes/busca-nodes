import React,{useEffect,useRef,useState} from 'react';
import {gerar,agrupar,aberta,chave} from './rompimentos.js';

function Card({g,data,ctos}){
  const [f,setF]=useState({prio:'',porta:'',split:'',gbic:'',fora:false});
  const [edit,setEdit]=useState(null),[aviso,setAviso]=useState('');
  const r=gerar({partes:g.partes,cidade:g.cidade,prio:{value:f.prio},porta:{value:f.porta},split:{value:f.split},gbic:{value:f.gbic},incluirFora:f.fora,aviso:{}},data,ctos);
  const texto=edit??r.texto;
  const campo=k=>({value:f[k],onChange:e=>{setF({...f,[k]:e.target.value});setEdit(null);setAviso('')}});
  const copiar=async()=>{
    if(!f.porta||!f.split||(r.p==='m'&&!f.gbic.trim())) return setAviso(r.p==='m'?'Escolha porta e splitagem e preencha o GBIC.':'Escolha porta e splitagem.');
    await navigator.clipboard.writeText(texto); setAviso('Copiado!');
  };
  return <article className="romp-card">
    <b>{g.ativa?'Aberta':'Encerrada'}: {g.cidade}, VLAN {g.partes.map(o=>o.VLAN).join(', ')}</b>
    {g.partes.length>1&&<div>{g.partes.length} quedas juntadas (até 3 min): {[...g.motivos].join(', ')}</div>}
    <div className="romp-row">
      <select {...campo('prio')}><option value="">Prioridade automática</option><option value="b">Baixa</option><option value="m">Média</option><option value="a">Alta</option></select>
      <select {...campo('porta')}><option value="">Porta PON: selecione</option><option value="ACESA">Porta acesa</option><option value="APAGADA">Porta apagada</option></select>
      <select {...campo('split')}><option value="">Splitagem: selecione</option><option value="nao">Não possui splitagem</option><option value="sim">Possui splitagem</option></select>
      {r.p==='m'&&<input placeholder="GBIC dBm" {...campo('gbic')}/>}
    </div>
    {r.aviso&&<div className="io-msg pending">{r.aviso}</div>}
    {r.temFora&&<label><input type="checkbox" checked={f.fora} onChange={e=>{setF({...f,fora:e.target.checked});setEdit(null)}}/> incluir os nodes fora das VLANs do alerta</label>}
    <textarea rows={18} value={texto} onChange={e=>setEdit(e.target.value)}/>
    <div className="romp-row"><button className="chip io" onClick={copiar}>Copiar mensagem</button><span>{aviso}</span></div>
  </article>;
}

export default function Rompimentos({data,ativo,onAbertas}){
  const [feed,setFeed]=useState(null),[agora,setAgora]=useState(Date.now());
  const [juntar,setJuntar]=useState(true),[todas,setTodas]=useState(false);
  const vistas=useRef(null);
  useEffect(()=>{
    const ouvir=e=>{ if(e.source===window&&e.origin===location.origin&&e.data?.tipo==='romp:dados') setFeed(e.data.feed); };
    addEventListener('message',ouvir);
    postMessage({tipo:'romp:pedir'},location.origin);
    const t=setInterval(()=>setAgora(Date.now()),15000);
    return ()=>{removeEventListener('message',ouvir);clearInterval(t)};
  },[]);
  useEffect(()=>{
    if(!feed) return;
    const novas=feed.linhas.filter(aberta).filter(o=>!vistas.current?.has(chave(o)));
    if(vistas.current&&novas.length&&window.Notification?.permission==='granted') new Notification('Nova queda',{body:novas.map(o=>`${o.Cidade} VLAN ${o.VLAN}`).join(', ')});
    vistas.current=new Set([...(vistas.current||[]),...feed.linhas.map(chave)]);
    onAbertas(agrupar(feed.linhas,juntar,data).filter(g=>g.ativa).length);
  },[feed,juntar]);
  const grupos=feed?agrupar(feed.linhas,juntar,data).filter(g=>todas||g.ativa).reverse():[];
  const velho=feed&&agora-feed.em>120000;
  return <section hidden={!ativo}>
    <h1>Rompimentos</h1>
    <div className="romp-row">
      <label><input type="checkbox" checked={juntar} onChange={e=>setJuntar(e.target.checked)}/> juntar quedas do mesmo horário</label>
      <label><input type="checkbox" checked={todas} onChange={e=>setTodas(e.target.checked)}/> mostrar resolvidas</label>
    </div>
    {!feed&&<div className="io-msg pending">Sem dados do Grafana. Instale o script e abra o painel de quedas neste navegador.</div>}
    {feed&&<div className={`io-msg ${velho?'error':'ok'}`}>Última leitura do Grafana às {new Date(feed.em).toLocaleTimeString('pt-BR')}{velho?'. Está desatualizada: confira a aba do Grafana.':''}</div>}
    {feed&&!grupos.length&&<p>Nenhuma queda aberta.</p>}
    {grupos.map(g=><Card key={g.partes.map(chave).join()} g={g} data={data} ctos={feed.ctos}/>)}
  </section>;
}
