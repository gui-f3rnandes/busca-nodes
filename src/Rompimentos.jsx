import React,{memo,useCallback,useEffect,useMemo,useRef,useState} from 'react';
import {createPortal} from 'react-dom';
import {gerar,agrupar,aberta,chave} from './rompimentos.js';

const Card=memo(function Card({g,data,ctos,turno,onRegistrar}){
  const [f,setF]=useState({prio:'',porta:'',split:'',gbic:''});
  const [edit,setEdit]=useState(null),[aviso,setAviso]=useState('');
  // turno refaz a saudação (bom dia, boa tarde, boa noite)
  const r=useMemo(()=>gerar({partes:g.partes,cidade:g.cidade,prio:{value:f.prio},porta:{value:f.porta},split:{value:f.split},gbic:{value:f.gbic},aviso:{}},data,ctos),[g,f,data,ctos,turno]);
  const texto=edit??r.texto;
  const campo=k=>({value:f[k],onChange:e=>{setF({...f,[k]:e.target.value});setEdit(null);setAviso('')}});
  const copiar=async()=>{
    if(!f.porta||!f.split||(r.p==='m'&&!f.gbic.trim())) return setAviso(r.p==='m'?'Escolha porta e splitagem e preencha o GBIC.':'Escolha porta e splitagem.');
    await navigator.clipboard.writeText(texto); setAviso('Copiado!');
  };
  const P={b:['Baixa','#34d399'],m:['Média','#fde047'],a:['Alta','#f87171']}[r.p];
  const vlans=[...new Set(g.partes.flatMap(o=>String(o.VLAN).match(/\d+/g)||[]))].join(', ');
  const fora=g.partes.reduce((s,o)=>s+(+o['Ainda desconectados']||0),0);
  const hora=g.partes[0]['Data e hora'];
  useEffect(()=>{ if(g.ativa) onRegistrar({chaves:g.partes.map(chave),cidade:g.cidade,vlans,hora,fora,texto,notas:r.aviso}); },[texto,r.aviso,fora,g.ativa]);
  const total=g.partes.reduce((s,o)=>s+(+String(o['O que aconteceu']).match(/(\d+) clientes? descon/)?.[1]||0),0);
  const falta=[!f.porta&&'porta',!f.split&&'splitagem',r.p==='m'&&!f.gbic.trim()&&'GBIC'].filter(Boolean);
  return <div className="romp-linha">
    <article className="romp-card romp-form" style={{'--cor':P[1]}}>
      <header><span className="romp-selo">{P[0]} prioridade{g.ativa?'':' • encerrada'}</span><time>{hora}</time></header>
      <h2>{g.cidade}</h2>
      <div className="romp-chips">{vlans.split(', ').map(v=><i key={v}>VLAN {v}</i>)}</div>
      <div className="romp-nums"><span><b>{total}</b> desconectaram</span><span><b>{fora}</b> ainda fora</span></div>
      {g.partes.length>1&&<small>{g.partes.length} quedas juntadas: {[...g.motivos].join(', ')}</small>}
      <div className="romp-campos">
        <select {...campo('prio')}><option value="">Prioridade automática</option><option value="b">Baixa</option><option value="m">Média</option><option value="a">Alta</option></select>
        <select {...campo('porta')}><option value="">Porta PON: selecione</option><option value="ACESA">Porta acesa</option><option value="APAGADA">Porta apagada</option></select>
        <select {...campo('split')}><option value="">Splitagem: selecione</option><option value="nao">Não possui splitagem</option><option value="sim">Possui splitagem</option></select>
        {r.p==='m'&&<input placeholder="GBIC dBm" {...campo('gbic')}/>}
      </div>
      <textarea value={texto} onChange={e=>setEdit(e.target.value)}/>
      <button type="button" className="romp-copiar" onClick={copiar}>{aviso==='Copiado!'?'✓ Copiado':'Copiar mensagem'}</button>
      {!!falta.length&&<small>Falta escolher: {falta.join(', ')}</small>}
    </article>
    <aside><Notas texto={r.aviso}/></aside>
  </div>;
});

// Cada aviso vira um cartão amarelo, com um item por linha
function Notas({texto}){
  return texto.split('\n').filter(Boolean).map(n=>{
    const i=n.indexOf(': ');
    return <div key={n} className="io-msg pending romp-nota">{i<0?n:<><b>{n.slice(0,i)}</b><ul>{n.slice(i+2).replace(/\.$/,'').split('; ').map(x=><li key={x}>{x}</li>)}</ul></>}</div>;
  });
}

const HIST='romp:historico';
const lerHist=()=>{ try{ return JSON.parse(localStorage.getItem(HIST))||[]; }catch{ return []; } };

export default memo(Rompimentos);
function Rompimentos({data,ativo,onAbertas}){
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
  },[feed]);
  // Só recalcula quando as quedas mudam, não a cada leitura igual do Grafana
  const sig=feed?JSON.stringify([feed.linhas,feed.ctos]):'';
  const calc=useMemo(()=>({todos:feed?agrupar(feed.linhas,juntar,data):[],ctos:feed?.ctos}),[sig,juntar,data]);
  const grupos=useMemo(()=>calc.todos.filter(g=>todas||g.ativa).reverse(),[calc,todas]);
  const turno=[12,18,24].findIndex(h=>new Date(agora).getHours()<h);
  const velho=feed&&agora-feed.em>120000;
  useEffect(()=>{ onAbertas(calc.todos.filter(g=>g.ativa).length); },[calc]);
  const [hist,setHist]=useState(lerHist),[ver,setVer]=useState(null);
  const registrar=useCallback(item=>setHist(h=>{
    const i=h.findIndex(x=>x.chaves.some(k=>item.chaves.includes(k)));
    const resto=h.filter(x=>!x.chaves.some(k=>item.chaves.includes(k)));
    resto.splice(Math.max(i,0),0,item);
    const novo=resto.slice(0,50);
    try{ localStorage.setItem(HIST,JSON.stringify(novo)); }catch{}
    return novo;
  }),[]);
  const atuais=new Set((feed?.linhas||[]).filter(aberta).map(chave));
  const passadas=hist.filter(h=>!h.chaves.some(k=>atuais.has(k)));
  return <section hidden={!ativo}>
    <div className="romp-topo">
      <h1>Rompimentos</h1>
      {feed&&<span className={`romp-status ${velho?'velho':''}`}>{velho?'Sem atualizar desde':'Grafana lido às'} {new Date(feed.em).toLocaleTimeString('pt-BR')}</span>}
      <label><input type="checkbox" checked={juntar} onChange={e=>setJuntar(e.target.checked)}/> juntar mesmo problema</label>
      <label><input type="checkbox" checked={todas} onChange={e=>setTodas(e.target.checked)}/> mostrar resolvidas</label>
    </div>
    <div className="romp-pagina">
      <aside className="romp-hist">
        <h3>Histórico</h3>
        {!passadas.length&&<p className="romp-vazio">As quedas encerradas aparecem aqui.</p>}
        {passadas.map(h=><button type="button" key={h.chaves.join()} className="io-msg pending romp-nota" onClick={()=>setVer(h)}>
          <b>{h.cidade}</b><br/>{h.hora} • VLAN {h.vlans}
        </button>)}
      </aside>
      <div>
        <div className="romp-linha romp-cab"><h3>Quedas abertas ({grupos.length})</h3><h3>Avisos</h3></div>
        {!feed&&<p className="romp-vazio">Sem dados do Grafana. Instale o script e abra o painel de quedas neste navegador.</p>}
        {feed&&!grupos.length&&<p className="romp-vazio">Nenhuma queda aberta.</p>}
        {grupos.map(g=><Card key={g.partes.map(chave).join()} g={g} data={data} ctos={calc.ctos} turno={turno} onRegistrar={registrar}/>)}
      </div>
    </div>
    {ver&&createPortal(<div className="modal-backdrop" onClick={e=>e.target===e.currentTarget&&setVer(null)}>
      <div className="modal modal-narrow romp-form">
        <div className="modal-head"><h2>{ver.hora} • {ver.cidade}</h2><button type="button" className="modal-close" onClick={()=>setVer(null)}>✕</button></div>
        <Notas texto={ver.notas}/>
        <textarea rows={16} readOnly value={ver.texto}/>
        <button className="chip io" onClick={()=>navigator.clipboard.writeText(ver.texto)}>Copiar mensagem</button>
      </div>
    </div>,document.body)}
  </section>;
}
