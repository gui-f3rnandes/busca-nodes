// Gerado a partir do script do Grafana: monta e agrupa as mensagens de rompimento
const X = '[CONFERIR]';
let base = [], detalhe = {};
  const nums = s => String(s ?? '').match(/\d+/g) || [];
  const semAcento = new Map();
  const norm = s => {
    const k = String(s ?? '');
    if (!semAcento.has(k)) semAcento.set(k, k.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase());
    return semAcento.get(k);
  };
  // A base só é reprocessada quando ela muda
  const prontas = new WeakMap();
  const preparar = dados => {
    if (!prontas.has(dados)) prontas.set(dados, extrair(dados, '', []));
    return prontas.get(dados);
  };
  const chaveDet = (vlan, de) => (String(vlan ?? '').match(/\d+/g) || []).join() + '|' + de;
  // O alerta diz a cidade; a base pode cadastrar pelo POP (ex.: POP-PALMEIRAS)
  const local = (reg, cidade, olt) => {
    const pop = norm(reg.c).match(/pop-([a-z ]+)/)?.[1].trim();
    return norm(reg.c).includes(norm(cidade)) || (!!pop && norm(olt).includes(pop));
  };

  function extrair(o, ctx, out) {
    if (Array.isArray(o)) o.forEach(x => extrair(x, ctx, out));
    else if (o && typeof o === 'object') {
      const get = re => { const k = Object.keys(o).find(k => re.test(k)); return k ? String(o[k] ?? '') : ''; };
      if (Object.keys(o).some(k => /vlan/i.test(k)))
        out.push({ c: get(/cidade|city|^pop/i) + ' ' + ctx, n: get(/^n[oó]de/i).replace(/^\s*node\s*/i, ''), v: get(/vlan/i), b: get(/bairro/i), olt: get(/^olt$/i) });
      else {
        const cid = Object.entries(o).filter(([k, x]) => /cidade|city|^pop/i.test(k) && typeof x === 'string').map(e => e[1]).join(' ');
        for (const [k, x] of Object.entries(o)) extrair(x, `${ctx} ${cid} ${k}`, out);
      }
    }
    return out;
  }

  const fraseSplit = (valor, varios) =>
    `✅ ${varios ? 'Os nodes' : 'O node'} ${valor === 'nao' ? `*não* ${varios ? 'possuem' : 'possui'}` : valor === 'sim' ? (varios ? '*possuem*' : '*possui*') : X} SPLITAGEM.`;

  function mensagem(c) {
    const partes = c.partes;
    const cidade = c.cidade && c.cidade !== '-' ? c.cidade : X;
    const vlans = [...new Set(partes.flatMap(o => nums(o.VLAN)))], avisos = [];
    let achados = base.filter(r => nums(r.v).some(v => vlans.includes(v)));
    const daCidade = achados.filter(r => local(r, cidade, partes.map(o => o.OLT).join()));
    if (daCidade.length) achados = daCidade;
    else if (achados.length) avisos.push('Cidade não confirmada na base.');
    // Se a coluna Node do alerta aponta nodes de uma VLAN, os outros dela ficam de fora
    for (const v of vlans) {
      const doAlerta = partes.filter(o => nums(o.VLAN).includes(v)).flatMap(o => nums(o.Node)).map(Number);
      const bate = r => nums(r.n).some(n => doAlerta.includes(+n));
      if (achados.some(r => nums(r.v).includes(v) && bate(r))) achados = achados.filter(r => !nums(r.v).includes(v) || bate(r));
    }
    const itens = achados.map(r => ({ n: r.n || X, v: r.v, b: r.b || X }));
    const faltam = vlans.filter(v => !itens.some(x => nums(x.v).includes(v)));
    faltam.forEach(v => {
      const o = partes.find(o => nums(o.VLAN).includes(v));
      itens.push({ n: o.Node, v, b: `${o.Bairro} ${X}` });
    });
    if (faltam.length) avisos.push('VLAN fora da base: ' + faltam.join(', ') + '.');
    const qtds = partes.map(o => String(o['O que aconteceu']).match(/(\d+) clientes? descon/)?.[1]);
    const soma = qtds.reduce((a, q) => a + (+q || 0), 0);
    const total = qtds.every(Boolean) ? soma : undefined;
    const p = c.p = c.prio.value || (soma >= 64 ? 'a' : soma >= 17 ? 'm' : 'b');

    // Uma entrada por node
    const nodes = new Map(), fora = new Map();
    const entrada = (n, chave) => nodes.get(chave) || nodes.set(chave, { n, v: new Set(), b: new Set(), ctos: new Set() }).get(chave);
    for (const x of itens)
      for (const n of nums(x.n).length ? nums(x.n) : [X]) {
        const e = entrada(n, n === X ? X + x.v : String(+n));
        e.v.add(x.v); e.b.add(x.b);
      }
    const semCto = [], outras = new Set();
    for (const o of partes) {
      const det = detalhe[chaveDet(o.VLAN, o.de_ms)], v = nums(o.VLAN);
      if (!det && /\+\s*\d+\s*CTOs/i.test(o.CTOs)) semCto.push(o.VLAN);
      for (const texto of [o.CTOs, ...(det || [])]) {
        if (/outra cidade/i.test(texto)) { outras.add(String(texto).replace(/\s*\(CTO de outra.*$/i, '')); continue; }
        for (const m of String(texto).matchAll(/NODE\s*(\d+)\s*-\s*CTO\s*(\d+)/gi)) {
          const k = String(+m[1]);
          let e = nodes.get(k);
          if (!e) {
            // Node fora das VLANs do alerta: entra com o cadastro da base.
            // Se houver mais de um, o alerta desempata pelo bairro.
            const doAlerta = norm(partes.map(p => p.Bairro).join(' / '));
            const reg = base.filter(r => local(r, cidade, o.OLT) && nums(r.n).some(n => +n === +m[1]))
              .sort((x, y) => doAlerta.includes(norm(y.b)) - doAlerta.includes(norm(x.b)))[0];
            fora.set(k, reg ? `NODE ${m[1]} (VLAN ${reg.v}, ${reg.b})` : `NODE ${m[1]} (não está na base)`);
            e = entrada(reg ? nums(reg.n).find(n => +n === +m[1]) : m[1], k);
            e.v.add(reg?.v || X); e.b.add(reg?.b || `${o.Bairro} ${X}`);
          }
          e.ctos.add(m[2].padStart(2, '0'));
        }
      }
    }
    if (p !== 'a' && semCto.length) avisos.push(`Clique na queda das VLANs ${semCto.join(', ')} para completar as CTOs.`);
    if (outras.size) avisos.push(`CTOs de outra cidade, fora da mensagem: ${[...outras].join('; ')}.`);
    if (fora.size) avisos.push(`Incluídos pela base, com VLAN fora do alerta: ${[...fora.values()].join('; ')}.`);
    const todos = [...nodes.values()], comCto = todos.filter(e => e.ctos.size);
    const cobertas = new Set(comCto.flatMap(e => [...e.v]));
    const escolhidos = p === 'a' ? todos : [...comCto, ...todos.filter(e => !e.ctos.size && ![...e.v].some(v => cobertas.has(v)))];
    const texto = escolhidos
      .sort((x, y) => (+x.n || 0) - (+y.n || 0))
      .map(e => {
        const vlan = [...e.v].join(', '), bairro = [...e.b].join(' / ');
        if (p === 'a') return `* *NODE ${e.n} - VLAN ${vlan} (${bairro})*`;
        const t = `NODE ${e.n} - CTO ${[...e.ctos].sort().join(', ') || X} / VLAN ${vlan} (${bairro}) - ${cidade}`;
        return p === 'm' ? `* *${t}*` : `* ${t}`;
      });

    const d = String(partes[0]['Data e hora']).match(/(\S+) (\d+):(\d+)/);
    const h = new Date().getHours();
    c.gbic.hidden = p !== 'm'; // GBIC só entra na média
    const gbic = c.gbic.value.replace(/dbm/i, '').trim() || X;
    c.aviso.textContent = [...new Set(avisos)].join('\n');
    return [
      { b: '🟢 *Baixa Prioridade*', m: '🟡 *Média Prioridade*', a: '🔴 *Alta Prioridade*' }[p],
      '',
      `${h < 12 ? 'Bom dia' : h < 18 ? 'Boa tarde' : 'Boa noite'}! Foi identificado um possível rompimento${p === 'a' ? ' em ' + cidade : ''}:`,
      '',
      ...texto,
      '',
      '',
      'Para notificarmos sobre essa ocorrência, foram realizadas as seguintes verificações:',
      '',
      `✅ Porta PON do equipamento óptico = *PORTA ${c.porta.value || X}*.`,
      `✅ Número de assinantes OFF com LOS = *${total || X} clientes*.`,
      `✅ Data e hora ${p === 'b' ? 'da desconexão' : 'do rompimento'}: *${d ? `${d[1]} às ${d[2]}h${d[3]}` : X}*.`,
      fraseSplit(c.split.value, p === 'a'),
      ...(p === 'm' ? [`✅ Sinal de saída do GBIC: *${gbic} dBm*`] : []),
      '✅ Segue no print em anexo o endereço dos assinantes.',
      '',
      'A partir desse ponto solicitamos que assuma a ocorrência juntamente com a equipe para verificação, onde estaremos dando apoio técnico caso necessitem.',
      'O suporte irá acompanhar informando os assinantes que entrarem em contato.'
    ].join('\n');
  }

  const minutos = o => {
    const m = String(o['Data e hora']).match(/(\d+)\/(\d+) (\d+):(\d+)/);
    return m ? Date.UTC(2000, m[2] - 1, m[1], m[3], m[4]) / 60000 : 0;
  };

export const chave = o => [o['Data e hora'], o.VLAN, o.OLT].join('|');
export const aberta = o => o.Status !== 'RESOLVIDO' && o['Ainda desconectados'] !== '0';
export function gerar(c, dados, ctos) {
  base = preparar(dados); detalhe = ctos || {};
  const texto = mensagem(c);
  return { texto, p: c.p, aviso: c.aviso.textContent };
}
// Mesma cidade e até 5 min de diferença = mesma ocorrência
export function agrupar(linhas, juntar, dados) {
  base = preparar(dados);
  // Bairros de cada queda: os da base; se a VLAN não estiver lá, os do alerta
  const calculados = new Map();
  const bairros = o => {
    if (calculados.has(o)) return calculados.get(o);
    const daBase = base.filter(r => local(r, o.Cidade, o.OLT) && nums(r.v).some(v => nums(o.VLAN).includes(v))).map(r => r.b);
    const lista = (daBase.length ? daBase : [o.Bairro]).flatMap(b => String(b).split('/')).map(b => b.trim()).filter(b => b && b !== '-' && norm(b) !== 'zona rural');
    calculados.set(o, [...new Set(lista)]);
    return calculados.get(o);
  };
  // "Jardim Guanabara" e "GUANABARA" contam como o mesmo bairro
  const nucleo = b => norm(b).replace(/\b(jardim|jd|parque|pq|residencial|res)\b/g, '').trim();
  const comum = (a, b) => bairros(a).find(x => bairros(b).some(y => nucleo(x) === nucleo(y)));
  const pops = o => norm(o.OLT).split(/[^a-z0-9]+/).filter(t => /^[a-z]{3,}$/.test(t) && !['pop', 'olt', 'olts', 'huawei'].includes(t));
  // Até 3 min: bairro OU mesmo POP. Até 15 min: precisa dos dois.
  const relacao = (a, b, min) => {
    const bairro = comum(a, b), pop = pops(a).find(t => pops(b).includes(t));
    if (min <= 3 && (bairro || pop)) return bairro ? `bairro em comum (${bairro})` : `mesmo POP (${pop.toUpperCase()})`;
    return min <= 15 && bairro && pop ? `mesmo POP (${pop.toUpperCase()}) e bairro ${bairro}, ${min} min depois` : null;
  };
  const grupos = [];
  linhas.map(o => ({ o, t: minutos(o), ativa: aberta(o) })).sort((a, b) => a.t - b.t).forEach(l => {
    let motivo;
    let g = juntar && l.o.Cidade !== '-' && grupos.find(g => g.ativa === l.ativa && g.cidade === l.o.Cidade && g.partes.some(o => (motivo = relacao(o, l.o, l.t - g.t))));
    if (!g) grupos.push(g = { ativa: l.ativa, cidade: l.o.Cidade, t: l.t, partes: [], motivos: new Set() });
    else g.motivos.add(motivo);
    g.partes.push(l.o);
  });
  return grupos;
}
