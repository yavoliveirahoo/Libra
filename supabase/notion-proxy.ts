// Supabase Edge Function: notion-proxy
// Lê o banco de cartões do Notion e devolve o JSON que o app Balanceador espera.
//   GET /functions/v1/notion-proxy/<PROXY_TOKEN>/cartoes          -> lista de cartões
//   GET /functions/v1/notion-proxy/<PROXY_TOKEN>/cartoes?debug=1  -> mostra as colunas que o Notion tem e quais foram usadas
//   GET /functions/v1/notion-proxy/<PROXY_TOKEN>/lancamentos      -> compras dos cartões dos últimos 70 dias (?dias=N, até 400)
//   GET /functions/v1/notion-proxy/<PROXY_TOKEN>/lancamentos?debug=1
//
// Segredos (Edge Functions -> Secrets): NOTION_TOKEN, NOTION_DATABASE_ID, PROXY_TOKEN
// Novo para /lancamentos: NOTION_LANC_DB_ID (ID do banco "Lançamentos dos Cartões")
// (opcional: NOTION_DATA_SOURCE_ID, se o banco tiver mais de uma fonte de dados)

const ORIGEM_PERMITIDA = "https://yavoliveirahoo.github.io";
const VERSAO_NOVA = "2025-09-03";   // bancos e "fontes de dados" separados
const VERSAO_ANTIGA = "2022-06-28"; // continua valendo para bancos com uma fonte só

// Nomes aceitos para cada coluna do Notion (sem acento, sem espaço, sem maiúscula: "Fatura atual" = "faturaatual").
// Se as suas colunas tiverem outros nomes, acrescente aqui.
const CAMPOS: Record<string, string[]> = {
  cartao: ["cartao", "nome", "name", "card"],
  fatura_atual: ["faturaatual", "fatura", "valordafatura", "valorfatura"],
  limite: ["limite", "limitetotal"],
  disponivel: ["disponivel", "limitedisponivel"],
  fecha_dia: ["fechadia", "diafechamento", "fechamento", "fecha"],
  vence_dia: ["vencedia", "diavencimento", "vencimento", "vence"],
  atualizado_em: ["atualizadoem", "atualizado", "ultimaatualizacao", "dataatualizacao"],
};

const CAMPOS_L: Record<string, string[]> = {
  descricao: ["descricao", "nome", "name", "estabelecimento"],
  data: ["data", "date", "datadacompra"],
  cartao: ["cartao", "card"],
  valor: ["valor", "amount", "valortotal"],
  categoria: ["categoria", "category"],
  id: ["id", "idtransacao", "transacao", "transactionid"],
  fatura: ["fatura", "datafatura", "fechamento", "fechamentodafatura"],
};

const norm = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]/g, "");

// ---------- leitura dos tipos de coluna do Notion ----------
// deno-lint-ignore no-explicit-any
function valorBruto(p: any): any {
  if (!p) return null;
  switch (p.type) {
    // deno-lint-ignore no-explicit-any
    case "title": return (p.title || []).map((t: any) => t.plain_text).join("");
    // deno-lint-ignore no-explicit-any
    case "rich_text": return (p.rich_text || []).map((t: any) => t.plain_text).join("");
    case "number": return p.number;
    case "string": return p.string;
    case "boolean": return p.boolean;
    case "select": return p.select?.name ?? null;
    case "status": return p.status?.name ?? null;
    case "date": return p.date?.start ?? null;
    case "last_edited_time": return p.last_edited_time ?? null;
    case "created_time": return p.created_time ?? null;
    case "formula": return p.formula ? valorBruto({ type: p.formula.type, [p.formula.type]: p.formula[p.formula.type] }) : null;
    case "rollup": {
      const r = p.rollup;
      if (!r) return null;
      if (r.type === "number") return r.number;
      if (r.type === "date") return r.date?.start ?? null;
      if (r.type === "array") return r.array?.length ? valorBruto(r.array[0]) : null;
      return null;
    }
    default: return null;
  }
}
function paraNumero(v: unknown): number | null {
  if (typeof v === "number") return isFinite(v) ? v : null;
  if (typeof v !== "string") return null;
  let t = v.trim().replace(/[^\d,.\-]/g, "");
  if (!t) return null;
  if (t.includes(",")) t = t.replace(/\./g, "").replace(",", ".");
  const n = parseFloat(t);
  return isFinite(n) ? n : null;
}
const r2 = (n: number) => Math.round(n * 100) / 100;
function paraDia(v: unknown): number | null {   // número 13, texto "13" ou uma data (usa o dia do mês)
  if (typeof v === "string" && /^\d{4}-\d{2}-\d{2}/.test(v)) return Number(v.slice(8, 10));
  const n = paraNumero(v);
  return n !== null && Number.isInteger(n) && n >= 1 && n <= 31 ? n : null;
}
function paraData(v: unknown): string | null {
  return typeof v === "string" && /^\d{4}-\d{2}-\d{2}/.test(v) ? v.slice(0, 10) : null;
}
// deno-lint-ignore no-explicit-any
function achar(props: Record<string, any>, candidatos: string[]): [string | null, any] {
  const porNome = new Map(Object.keys(props).map((n) => [norm(n), n]));
  for (const c of candidatos) { const real = porNome.get(c); if (real) return [real, props[real]]; }
  return [null, null];
}

// deno-lint-ignore no-explicit-any
export function paginaParaCartao(page: any) {
  const props = page.properties || {};
  const v = (campo: string) => valorBruto(achar(props, CAMPOS[campo])[1]);
  const cartao = String(v("cartao") ?? "").trim();
  if (!cartao) return null;
  const fatura = paraNumero(v("fatura_atual"));
  const limite = paraNumero(v("limite"));
  let disponivel = paraNumero(v("disponivel"));
  if (disponivel === null && limite !== null && fatura !== null) disponivel = limite - fatura;
  return {
    cartao,
    fatura_atual: fatura === null ? null : r2(fatura),   // null = coluna não encontrada ou vazia (o app avisa)
    limite: limite === null ? null : r2(limite),
    disponivel: disponivel === null ? null : r2(disponivel),
    fecha_dia: paraDia(v("fecha_dia")),
    vence_dia: paraDia(v("vence_dia")),
    atualizado_em: paraData(v("atualizado_em")) ?? paraData(page.last_edited_time),
  };
}

// deno-lint-ignore no-explicit-any
export function paginaParaLancamento(page: any) {
  const props = page.properties || {};
  const v = (campo: string) => valorBruto(achar(props, CAMPOS_L[campo])[1]);
  const data = paraData(v("data")), valor = paraNumero(v("valor"));
  if (!data || valor === null) return null;
  return {
    id: String(v("id") ?? "").trim().slice(0, 80) || page.id,
    data,
    cartao: String(v("cartao") ?? "").trim().slice(0, 40),
    descricao: String(v("descricao") ?? "").trim().slice(0, 80),
    valor: r2(valor),
    categoria: String(v("categoria") ?? "").trim().slice(0, 40) || null,
    fatura: paraData(v("fatura")),   // opcional: data de fechamento da fatura em que a compra caiu
  };
}

// ---------- Notion ----------
async function notion(caminho: string, versao: string, init?: RequestInit) {
  return await fetch("https://api.notion.com" + caminho, {
    ...init,
    headers: { Authorization: `Bearer ${Deno.env.get("NOTION_TOKEN")}`, "Notion-Version": versao, "Content-Type": "application/json" },
  });
}
// deno-lint-ignore no-explicit-any
// deno-lint-ignore no-explicit-any
async function paginar(caminho: string, versao: string, extra: Record<string, any> = {}): Promise<any[]> {
  // deno-lint-ignore no-explicit-any
  const todas: any[] = [];
  let cursor: string | undefined;
  for (let i = 0; i < 10; i++) {   // até 1000 linhas
    const r = await notion(caminho, versao, { method: "POST", body: JSON.stringify({ page_size: 100, ...extra, ...(cursor ? { start_cursor: cursor } : {}) }) });
    if (!r.ok) {
      const corpo = await r.json().catch(() => ({}));
      throw new Error(`notion ${r.status} ${corpo?.code ?? ""}`.trim());
    }
    const j = await r.json();
    todas.push(...(j.results || []));
    if (!j.has_more || !j.next_cursor) break;
    cursor = j.next_cursor;
  }
  return todas;
}
// deno-lint-ignore no-explicit-any
async function lerPaginas(id: string, fonteFixa: string | null, extra: Record<string, any> = {}): Promise<any[]> {
  let fonte = fonteFixa;
  if (!fonte) {   // API nova: o banco é um contêiner; descobre a fonte de dados dele
    try {
      const r = await notion("/v1/databases/" + id, VERSAO_NOVA);
      if (r.ok) fonte = (await r.json())?.data_sources?.[0]?.id ?? null;
    } catch (_) { /* tenta os outros caminhos */ }
  }
  const tentativas: Array<() => Promise<unknown[]>> = [];
  if (fonte) tentativas.push(() => paginar(`/v1/data_sources/${fonte}/query`, VERSAO_NOVA, extra));
  tentativas.push(() => paginar(`/v1/data_sources/${id}/query`, VERSAO_NOVA, extra));   // o ID colado já era de uma fonte de dados
  tentativas.push(() => paginar(`/v1/databases/${id}/query`, VERSAO_ANTIGA, extra));    // API antiga
  let ultimoErro: unknown = new Error("notion");
  for (const t of tentativas) {
    try { return await t() as unknown[]; } catch (e) { ultimoErro = e; }
  }
  throw ultimoErro;
}

// ---------- servidor ----------
function iguais(a: string, b: string) {   // comparação sem "vazar" onde diferiu
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

export async function tratar(req: Request): Promise<Response> {
  const cors = {
    "Access-Control-Allow-Origin": ORIGEM_PERMITIDA,
    "Vary": "Origin",
    "Access-Control-Allow-Methods": "GET, OPTIONS",
    "Access-Control-Allow-Headers": "accept, content-type, authorization, apikey, cache-control, pragma",
  };
  const json = (obj: unknown, status = 200) =>
    new Response(JSON.stringify(obj), { status, headers: { ...cors, "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" } });
  try {
    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
    if (req.method !== "GET") return json({ erro: "método não permitido" }, 405);

    const token = Deno.env.get("PROXY_TOKEN") || "";
    if (token.length < 16 || !Deno.env.get("NOTION_TOKEN") || !Deno.env.get("NOTION_DATABASE_ID")) return json({ erro: "configuração incompleta" }, 500);

    const url = new URL(req.url);
    const partes = url.pathname.split("/").filter(Boolean).map((p) => decodeURIComponent(p));
    const rota = partes[partes.length - 1];
    if (!partes.some((p) => iguais(p, token)) || (rota !== "cartoes" && rota !== "lancamentos")) return json({ erro: "não encontrado" }, 404);

    if (rota === "lancamentos") {
      const idL = Deno.env.get("NOTION_LANC_DB_ID");
      if (!idL) return json({ erro: "configuração incompleta", detalhe: "falta NOTION_LANC_DB_ID" }, 500);
      const dias = Math.min(400, Math.max(1, Number(url.searchParams.get("dias")) || 70));
      const desde = new Date(Date.now() - dias * 864e5).toISOString().slice(0, 10);
      const colData = Deno.env.get("NOTION_LANC_DATA_COL") || "Data";
      const debug = url.searchParams.get("debug") === "1";
      const extra = debug ? { page_size: 5 } : {
        filter: { property: colData, date: { on_or_after: desde } },
        sorts: [{ property: colData, direction: "descending" }],
      };
      const pags = await lerPaginas(idL, null, extra);
      if (debug) {
        const props = pags[0]?.properties || {};
        const usadas = new Map<string, string>();
        for (const campo of Object.keys(CAMPOS_L)) { const [nome] = achar(props, CAMPOS_L[campo]); if (nome) usadas.set(nome, campo); }
        return json({
          linhas_amostra: pags.length,
          colunas: Object.keys(props).map((nome) => ({ nome, tipo: props[nome]?.type, usada_como: usadas.get(nome) ?? null })),
          campos_sem_coluna: Object.keys(CAMPOS_L).filter((c) => ![...usadas.values()].includes(c) && c !== "categoria" && c !== "fatura"),
          exemplo: pags[0] ? paginaParaLancamento(pags[0]) : null,
        });
      }
      return json({ desde, lancamentos: pags.map(paginaParaLancamento).filter((l) => l !== null) });
    }

    const paginas = await lerPaginas(Deno.env.get("NOTION_DATABASE_ID")!, Deno.env.get("NOTION_DATA_SOURCE_ID") || null);
    if (url.searchParams.get("debug") === "1") {
      const props = paginas[0]?.properties || {};
      const usadas = new Map<string, string>();
      for (const campo of Object.keys(CAMPOS)) { const [nome] = achar(props, CAMPOS[campo]); if (nome) usadas.set(nome, campo); }
      return json({
        linhas: paginas.length,
        colunas: Object.keys(props).map((nome) => ({ nome, tipo: props[nome]?.type, usada_como: usadas.get(nome) ?? null })),
        campos_sem_coluna: Object.keys(CAMPOS).filter((c) => ![...usadas.values()].includes(c) && c !== "atualizado_em"),
      });
    }
    return json(paginas.map(paginaParaCartao).filter((c) => c !== null));
  } catch (e) {
    return json({ erro: "notion", detalhe: String((e as Error)?.message ?? "falha").slice(0, 80) }, 502);
  }
}

if (typeof Deno !== "undefined" && typeof Deno.serve === "function") Deno.serve(tratar);