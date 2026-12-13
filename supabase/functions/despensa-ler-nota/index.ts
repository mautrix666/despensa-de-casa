// Despensa de Casa — leitura automática da NFC-e a partir do link do QR code.
//
// Recebe { url } (link completo do QR), valida o host contra a lista de
// domínios oficiais de consulta de NFC-e das SEFAZ estaduais (nunca URL
// arbitrária, para não virar proxy aberto/SSRF), busca a página no servidor
// (o navegador não consegue por CORS), extrai os itens e devolve JSON:
//   { ok:true, nota:{ itens:[{nome,quantidade,unidade,preco}], chave,
//                     total, emitida_em, loja } }
// Em qualquer falha devolve { ok:false, erro } e o app cai no fluxo manual
// de copiar/colar o texto da nota.

const HOSTS_PERMITIDOS = new Set([
  // RS / SVRS (autorizadora de vários estados)
  "www.sefaz.rs.gov.br", "sefaz.rs.gov.br", "dfe-portal.svrs.rs.gov.br",
  // Demais UFs (endereços oficiais de consulta via QR-Code)
  "www.sefaznet.ac.gov.br", "nfce.sefaz.al.gov.br", "sistemas.sefaz.am.gov.br",
  "www.sefaz.ap.gov.br", "nfe.sefaz.ba.gov.br", "nfce.sefaz.ce.gov.br",
  "www.fazenda.df.gov.br", "app.sefaz.es.gov.br", "www.sefaz.go.gov.br",
  "www.nfce.sefaz.ma.gov.br", "nfce.fazenda.mg.gov.br", "www.dfe.ms.gov.br",
  "www.sefaz.mt.gov.br", "appnfc.sefa.pa.gov.br", "www.sefaz.pb.gov.br",
  "nfce.sefaz.pe.gov.br", "www.sefaz.pi.gov.br", "www.fazenda.pr.gov.br",
  "www4.fazenda.rj.gov.br", "nfce.set.rn.gov.br", "www.nfce.sefin.ro.gov.br",
  "www.sefaz.rr.gov.br", "sat.sef.sc.gov.br", "www.nfce.se.gov.br",
  "www.nfce.fazenda.sp.gov.br", "www.sefaz.to.gov.br",
]);

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS, "Content-Type": "application/json" },
  });
}

function hostPermitido(u: URL): boolean {
  return u.protocol === "https:" && HOSTS_PERMITIDOS.has(u.hostname.toLowerCase());
}

async function buscarPagina(inicial: URL): Promise<{ html: string; final: string }> {
  let atual = inicial;
  for (let i = 0; i < 6; i++) {
    if (!hostPermitido(atual)) throw new Error("host_nao_permitido:" + atual.hostname);
    const r = await fetch(atual.toString(), {
      redirect: "manual",
      headers: {
        "User-Agent":
          "Mozilla/5.0 (Linux; Android 14; SM-S928B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36",
        "Accept": "text/html,application/xhtml+xml",
        "Accept-Language": "pt-BR,pt;q=0.9",
      },
    });
    if (r.status >= 300 && r.status < 400) {
      const loc = r.headers.get("location");
      if (!loc) throw new Error("redirect_sem_destino");
      atual = new URL(loc, atual);
      continue;
    }
    if (!r.ok) throw new Error("portal_http_" + r.status);
    const html = await r.text();
    if (html.length > 2_000_000) throw new Error("pagina_grande_demais");
    return { html, final: atual.toString() };
  }
  throw new Error("redirects_demais");
}

function htmlParaTexto(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|tr|li|h[1-6]|table)>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<").replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"').replace(/&#0?39;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n))
    .split("\n").map((l) => l.replace(/[ \t]+/g, " ").trim()).filter(Boolean).join("\n");
}

function numBR(s: string): number {
  return parseFloat(String(s).replace(/\./g, "").replace(",", ".")) || 0;
}

function parseNota(texto: string, chaveUrl: string | null) {
  const itens: { nome: string; quantidade: number; unidade: string; preco: number }[] = [];
  const re = /([^\n]{3,80}?)\s*\(C[óo]digo:[^)]*\)\s*\n?\s*Qtde\.?:?\s*([\d.,]+)\s*UN:?\s*([A-Za-z]+)\s*Vl\.?\s*Unit\.?:?\s*([\d.,]+)(?:\s*Vl\.?\s*Total:?\s*([\d.,]+))?/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(texto))) {
    const qtd = numBR(m[2]);
    itens.push({
      nome: m[1].trim(),
      quantidade: qtd,
      unidade: m[3].toLowerCase(),
      preco: Math.round((m[5] ? numBR(m[5]) / Math.max(qtd, 0.001) : numBR(m[4])) * 100) / 100,
    });
  }
  if (!itens.length) {
    const re2 = /^(.{3,60}?)\s+([\d.,]+)\s*(UN|KG|G|L|ML|PCT|CX)\s*x\s*([\d.,]+)/gim;
    while ((m = re2.exec(texto))) {
      itens.push({ nome: m[1].trim(), quantidade: numBR(m[2]), unidade: m[3].toLowerCase(), preco: numBR(m[4]) });
    }
  }
  const chaveM = texto.replace(/\D/g, " ").match(/\b\d{44}\b/);
  const totalM = texto.match(/Valor\s*a\s*pagar[^\d]*([\d.,]+)/i) ||
    texto.match(/Valor\s*total[^\d]*([\d.,]+)/i);
  const dataM = texto.match(/Emiss[ãa]o:?\s*(\d{2}\/\d{2}\/\d{4}\s+\d{2}:\d{2}:\d{2})/i) ||
    texto.match(/(\d{2}\/\d{2}\/\d{4}\s+\d{2}:\d{2}:\d{2})/);
  // Loja: linha do nome do emitente, normalmente logo antes do CNPJ.
  let loja: string | null = null;
  const linhas = texto.split("\n");
  const idxCnpj = linhas.findIndex((l) => /CNPJ/i.test(l));
  if (idxCnpj > 0) {
    for (let i = idxCnpj - 1; i >= Math.max(0, idxCnpj - 3); i--) {
      const l = linhas[i].trim();
      if (l.length >= 5 && !/documento auxiliar|nota fiscal|consumidor/i.test(l)) { loja = l; break; }
    }
  }
  if (!loja) {
    const lojaM = texto.match(/^([A-ZÀ-Ú][A-ZÀ-Ú0-9 .,&-]{5,60})$/m);
    loja = lojaM ? lojaM[1].trim() : null;
  }
  return {
    itens,
    chave: (chaveM ? chaveM[0] : null) || chaveUrl,
    total: totalM ? numBR(totalM[1]) : itens.reduce((s, i) => s + i.preco * i.quantidade, 0),
    emitida_em: dataM ? dataM[1] : null,
    loja,
  };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ ok: false, erro: "metodo" }, 405);
  let url: URL;
  try {
    const body = await req.json();
    url = new URL(String(body?.url || ""));
  } catch {
    return json({ ok: false, erro: "url_invalida" }, 400);
  }
  if (!hostPermitido(url)) return json({ ok: false, erro: "host_nao_permitido" }, 400);
  const chaveUrl = (url.searchParams.get("p") || "").match(/^(\d{44})/)?.[1] || null;
  try {
    let html: string;
    try {
      ({ html } = await buscarPagina(url));
    } catch (e) {
      // O host www.sefaz.rs.gov.br reseta a conexão vinda do servidor; o mesmo
      // documento abre no portal SVRS só com a chave (formato |3|1 do QR v3).
      if (!chaveUrl) throw e;
      const svrs = new URL("https://dfe-portal.svrs.rs.gov.br/Dfe/QrCodeNFce");
      svrs.searchParams.set("p", chaveUrl + "|3|1");
      if (url.hostname === svrs.hostname) throw e;
      ({ html } = await buscarPagina(svrs));
    }
    const texto = htmlParaTexto(html);
    if (/captcha|verifica[çc][ãa]o de seguran[çc]a|acesso negado/i.test(texto) && !/Qtde/i.test(texto)) {
      return json({ ok: false, erro: "portal_bloqueou" });
    }
    const nota = parseNota(texto, chaveUrl);
    if (!nota.itens.length && chaveUrl && url.hostname !== "dfe-portal.svrs.rs.gov.br") {
      // Portal estadual respondeu sem os itens (login/erro): tenta o SVRS.
      const svrs = new URL("https://dfe-portal.svrs.rs.gov.br/Dfe/QrCodeNFce");
      svrs.searchParams.set("p", chaveUrl + "|3|1");
      const alt = parseNota(htmlParaTexto((await buscarPagina(svrs)).html), chaveUrl);
      if (alt.itens.length) return json({ ok: true, nota: alt });
    }
    if (!nota.itens.length) return json({ ok: false, erro: "sem_itens" });
    return json({ ok: true, nota });
  } catch (e) {
    return json({ ok: false, erro: String((e as Error)?.message || e) });
  }
});
