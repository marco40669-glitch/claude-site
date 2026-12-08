/**
 * Zelar Contabilidade – formulário do site → CRM da Omie
 *
 * Roda no Cloudflare Workers. As chaves da Omie ficam como "Secrets" no
 * Cloudflare e NUNCA aparecem no site nem no GitHub.
 *
 * Variáveis (Cloudflare → Worker → Settings → Variables and Secrets):
 *   OMIE_APP_KEY      (Secret)  App Key da Omie
 *   OMIE_APP_SECRET   (Secret)  App Secret da Omie
 *   SETUP_TOKEN       (Secret)  senha qualquer, usada só na rota /config
 *   OMIE_ORIGEM       (Text)    nCodigo da origem "Site"   (ListarOrigens)
 *   OMIE_SOLUCAO      (Text)    nCodigo da solução          (ListarSolucoes)
 *   OMIE_VENDEDOR     (Text)    opcional: nCodigo do vendedor (ListarUsuarios)
 *   ALLOWED_ORIGINS   (Text)    sites autorizados, separados por vírgula
 *
 * API Omie (documentação oficial):
 *   https://app.omie.com.br/api/v1/crm/contatos/       UpsertContato
 *   https://app.omie.com.br/api/v1/crm/oportunidades/  IncluirOportunidade
 */

const OMIE = 'https://app.omie.com.br/api/v1/crm/';

const PERFIS = {
  medico_pf: 'Médico(a) – pessoa física',
  medico_pj: 'Médico(a) – PJ / plantonista',
  clinica: 'Clínica ou consultório',
  saude: 'Outro profissional da saúde',
  outra: 'Outra área de serviços',
};

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const origin = request.headers.get('Origin') || '';
    const allowed = (env.ALLOWED_ORIGINS || '').split(',').map(s => s.trim()).filter(Boolean);
    const cors = {
      'Access-Control-Allow-Origin': allowed.includes(origin) ? origin : (allowed[0] || ''),
      'Access-Control-Allow-Methods': 'POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type',
      'Vary': 'Origin',
    };

    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });

    // Rota de configuração: lista os códigos internos de origens, soluções e vendedores.
    if (request.method === 'GET' && url.pathname === '/config') {
      if (!env.SETUP_TOKEN || url.searchParams.get('token') !== env.SETUP_TOKEN) {
        return json({ ok: false, erro: 'Não autorizado' }, 401);
      }
      const [origens, solucoes, usuarios] = await Promise.all([
        omie(env, 'origens', 'ListarOrigens', { pagina: 1, registros_por_pagina: 100 }),
        omie(env, 'solucoes', 'ListarSolucoes', { pagina: 1, registros_por_pagina: 100 }),
        omie(env, 'usuarios', 'ListarUsuarios', { pagina: 1, registros_por_pagina: 100 }),
      ]);
      return json({ origens, solucoes, usuarios });
    }

    if (request.method !== 'POST' || url.pathname !== '/lead') {
      return json({ ok: false, erro: 'Rota inválida' }, 404, cors);
    }
    if (allowed.length && !allowed.includes(origin)) {
      return json({ ok: false, erro: 'Origem não autorizada' }, 403, cors);
    }

    let d;
    try { d = await request.json(); } catch { return json({ ok: false, erro: 'Dados inválidos' }, 400, cors); }

    // Anti-spam: campo escondido que só robôs preenchem, e envio rápido demais.
    if (d.empresa_site || (Number(d.t) && Number(d.t) < 2000)) return json({ ok: true }, 200, cors);

    const nome = clean(d.nome, 120);
    const email = clean(d.email, 200).toLowerCase();
    const tel = String(d.whatsapp || '').replace(/\D/g, '').replace(/^55(?=\d{10,11}$)/, '');
    const perfil = PERFIS[d.perfil] ? d.perfil : 'outra';
    const msg = clean(d.mensagem, 1500);

    if (nome.length < 2) return json({ ok: false, erro: 'Informe seu nome.' }, 422, cors);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return json({ ok: false, erro: 'Informe um e-mail válido.' }, 422, cors);
    if (tel.length < 10 || tel.length > 11) return json({ ok: false, erro: 'Informe o WhatsApp com DDD.' }, 422, cors);
    if (d.consentimento !== true) return json({ ok: false, erro: 'É preciso aceitar o aviso de privacidade.' }, 422, cors);

    const agora = new Date();
    const dataBR = agora.toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' });
    const [primeiro, ...resto] = nome.split(/\s+/);

    try {
      // 1) Contato: upsert pelo código de integração derivado do e-mail (evita duplicar).
      const cCodInt = 'SITE-' + (await sha256(email)).slice(0, 15);
      const contato = await omie(env, 'contatos', 'UpsertContato', {
        identificacao: {
          cCodInt,
          cNome: primeiro.slice(0, 60),
          cSobrenome: resto.join(' ').slice(0, 60),
          ...(env.OMIE_VENDEDOR ? { nCodVend: Number(env.OMIE_VENDEDOR) } : {}),
        },
        telefone_email: { cDDDCel1: tel.slice(0, 2), cNumCel1: tel.slice(2), cEmail: email },
        cObs: `Contato criado pelo formulário do site em ${dataBR}.`,
      });
      if (!contato.nCod) throw new Error('Omie não devolveu o código do contato');

      // 2) Oportunidade no funil do CRM.
      const cCodIntOp = ('S' + agora.getTime().toString(36) + Math.random().toString(36).slice(2, 6)).toUpperCase().slice(0, 20);
      const op = await omie(env, 'oportunidades', 'IncluirOportunidade', {
        identificacao: {
          cCodIntOp,
          cDesOp: `Site – ${nome} – ${PERFIS[perfil]} – ${dataBR}`.slice(0, 100),
          nCodContato: contato.nCod,
          nCodSolucao: Number(env.OMIE_SOLUCAO),
          nCodOrigem: Number(env.OMIE_ORIGEM),
          ...(env.OMIE_VENDEDOR ? { nCodVendedor: Number(env.OMIE_VENDEDOR) } : {}),
        },
        observacoes: {
          cObs: [
            `Perfil: ${PERFIS[perfil]}`,
            `E-mail: ${email}`,
            `WhatsApp: (${tel.slice(0, 2)}) ${tel.slice(2)}`,
            msg ? `Mensagem: ${msg}` : '',
            `Consentimento LGPD registrado em ${dataBR} (aviso de privacidade do site).`,
          ].filter(Boolean).join('\n'),
        },
      });

      return json({ ok: true, oportunidade: op.nCodOp || null }, 200, cors);
    } catch (e) {
      console.error('Erro Omie:', e.message);
      return json({ ok: false, erro: 'Não foi possível registrar agora. Fale conosco pelo WhatsApp.' }, 502, cors);
    }
  },
};

async function omie(env, servico, call, param) {
  const r = await fetch(OMIE + servico + '/', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ call, app_key: env.OMIE_APP_KEY, app_secret: env.OMIE_APP_SECRET, param: [param] }),
  });
  const body = await r.json().catch(() => ({}));
  if (!r.ok || body.faultstring) throw new Error(`${call}: ${body.faultstring || r.status}`);
  return body;
}

function clean(v, max) {
  return String(v ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
}

async function sha256(s) {
  const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
}

function json(obj, status = 200, headers = {}) {
  return new Response(JSON.stringify(obj), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', ...headers } });
}
