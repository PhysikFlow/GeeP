import { useMemo } from 'react'
import type { Serie } from '../precos'
import type { Nativo } from '../store'
import { rsi, semanal, sma, ultimo } from './calc'
import { useDerivativos, useMedoGanancia, useVelasDiarias, useVelasOhlc, type Derivativos, type Vela } from './fontes'
import { useRegime } from './macro'
import { ALAVANCAGEM, MMR, PARES, atr, ema, type AnaliseShort, type Checagem, type Plano } from './short'
import { useVeredito } from './veredito'

// LONG 2x — o espelho do short, e conservador do mesmo jeito. A perda fica
// presa à margem (isolada), mas a 2x uma queda de ~50% liquida a posição, e o
// funding costuma ser CUSTO para quem está comprado (fica positivo quase o
// tempo todo). Não confundir com o veredito do app: lá é compra à vista, em
// parcelas, perto de fundos; aqui é uma operação alavancada, a favor da
// tendência, com stop. "Dá para longar" só aparece quando TRÊS coisas batem:
//
//   viés     a tendência é de alta (estrutura, médias, macro)?
//   entrada  existe um ponto bom AGORA (recuo até suporte, sem esticar)?
//   risco    os derivativos não mostram longs lotados e o stop cabe a 2x?
//
// Tendência de alta NÃO é oportunidade de long: alta já esticada, longs
// lotados, ganância extrema ou preço na zona de topo do ciclo são vetos. Os
// pesos e limites são pontos de partida, sem backtest — o app mostra cada
// critério para você conferir, não uma probabilidade.

export type VereditoLong = 'longar' | 'indefinido' | 'longe'

export type AnaliseLong = Omit<AnaliseShort, 'veredito'> & { veredito: VereditoLong }

export type ContextoLong = {
  regime: 1 | 2 | 3 | null
  termometroBtc: number | null
  /** Medo & Ganância de agora (0–100). */
  ganancia: number | null
  /** Para ETH/SOL: o par contra o BTC (força relativa). */
  contraBtc?: Serie
}

/** Funding "neutro" da Binance: 0,01% a cada 8 h é o juro embutido, não lotação. */
const FUNDING_NORMAL = 0.01

const pct = (v: number) => v.toLocaleString('pt-BR', { maximumFractionDigits: 1 })

/** As regras, sem rede: recebe as velas e os derivativos e devolve a análise. */
export function analisarLong(ativo: Nativo, v: Vela[], d: Derivativos | undefined, ctx: ContextoLong): AnaliseLong | null {
  if (v.length < 220) return null
  const closes: Serie = v.map((x) => [x.t, x.c])
  const preco = v[v.length - 1].c
  const m20 = ultimo(sma(closes, 20))!
  const m50s = sma(closes, 50)
  const m50 = ultimo(m50s)!
  const m50antes = m50s[m50s.length - 11]?.[1] ?? m50
  const m200 = ultimo(sma(closes, 200))!
  const e21s = ultimo(ema(semanal(closes), 21))
  const fechSemanal = ultimo(semanal(closes))!
  const a = atr(v)
  const atrPct = (a / preco) * 100
  const rsiD = ultimo(rsi(closes.slice(-120), 14))
  const ult = v.slice(-20)
  const ant = v.slice(-40, -20)
  const topoUlt = Math.max(...ult.map((x) => x.h))
  const topoAnt = Math.max(...ant.map((x) => x.h))
  const fundoUlt = Math.min(...ult.map((x) => x.l))
  const fundoAnt = Math.min(...ant.map((x) => x.l))
  const esticado = (preco - m20) / a

  // ---------------- viés ----------------
  const subindo = topoUlt > topoAnt && fundoUlt > fundoAnt
  const vies: Checagem[] = [
    { id: 'm200', nome: 'Preço acima da média de 200 dias', ok: preco > m200, valor: `${pct((preco / m200 - 1) * 100)}% da média` },
    { id: 'cruz', nome: 'Média de 50 acima da de 200 (cruz dourada)', ok: m50 > m200, valor: m50 > m200 ? 'sim' : 'não' },
    { id: 'm50', nome: 'Média de 50 dias subindo', ok: m50 > m50antes, valor: `${pct((m50 / m50antes - 1) * 100)}% em 10 dias` },
    { id: 'estrutura', nome: 'Topos e fundos ascendentes (20 dias)', ok: subindo, valor: subindo ? 'sim' : 'não' },
    { id: 'semanal', nome: 'Fechamento semanal acima da EMA de 21 semanas', ok: e21s == null ? null : fechSemanal > e21s, valor: e21s ? `${pct((fechSemanal / e21s - 1) * 100)}% da EMA` : '—' },
    { id: 'macro', nome: 'Ambiente em expansão (regime 1)', ok: ctx.regime == null ? null : ctx.regime === 1, valor: ctx.regime ? `nível ${ctx.regime}` : '—' },
  ]
  if (ativo === 'BTC') {
    const t = ctx.termometroBtc
    vies.push({ id: 'ciclo', nome: 'Preço não está caro no ciclo (termômetro ≤ 50)', ok: t == null ? null : t <= 50, valor: t == null ? '—' : `${Math.round(t)}/100` })
  } else {
    const cb = ctx.contraBtc
    const cbM = cb?.length ? ultimo(sma(cb, 50)) : null
    const cbAgora = ultimo(cb)
    vies.push({
      id: 'rel',
      nome: `${ativo}/BTC acima da média de 50 dias (mais forte que o BTC)`,
      ok: cbM == null || cbAgora == null ? null : cbAgora > cbM,
      valor: cbM && cbAgora ? `${pct((cbAgora / cbM - 1) * 100)}% da média` : '—',
    })
  }

  // ---------------- entrada ----------------
  const entrada: Checagem[] = [
    { id: 'esticado', nome: 'Alta não está esticada (até 1,5 ATR acima da média de 20)', ok: esticado < 1.5, valor: `${esticado.toLocaleString('pt-BR', { maximumFractionDigits: 1 })} ATR` },
    { id: 'rsi', nome: 'RSI diário entre 35 e 60 (sem sobrecompra)', ok: rsiD == null ? null : rsiD >= 35 && rsiD <= 60, valor: rsiD == null ? '—' : String(Math.round(rsiD)) },
    {
      id: 'suporte',
      nome: 'Perto de suporte (até 1 ATR acima da média de 20 ou de 50)',
      ok: (preco >= m20 && preco - m20 <= a) || (preco >= m50 && preco - m50 <= a),
      valor: `${pct((preco / m20 - 1) * 100)}% da média de 20`,
    },
  ]

  // ---------------- risco ----------------
  const fh = d?.fundingHist ?? []
  const f9 = fh.slice(-9)
  const fMedio = f9.length ? f9.reduce((s, [, x]) => s + x, 0) / f9.length : null // % por 8 h
  const ls = ultimo(d?.longShort)
  const oi = d?.oiValor ?? []
  const oiAgora = ultimo(oi)
  const oi7 = oi.length > 7 ? oi[oi.length - 8][1] : null
  const preco7 = v[v.length - 8]?.c
  const longsEntrando = oiAgora != null && oi7 != null && preco7 != null && preco > preco7 && oiAgora > oi7 * 1.1
  const risco: Checagem[] = [
    {
      id: 'funding',
      nome: 'Funding médio de 3 dias ≤ 0,01% / 8 h (longs não lotados; custo normal)',
      ok: fMedio == null ? null : fMedio <= FUNDING_NORMAL + 1e-9,
      valor: fMedio == null ? '—' : `${fMedio.toLocaleString('pt-BR', { maximumFractionDigits: 4 })}% / 8 h`,
    },
    { id: 'ls', nome: 'Contas compradas sem exagero (long/short ≤ 2)', ok: ls == null ? null : ls <= 2, valor: ls == null ? '—' : ls.toLocaleString('pt-BR', { maximumFractionDigits: 2 }) },
    { id: 'oi', nome: 'Sem enxurrada de longs novos (OI +10% com preço subindo em 7 dias)', ok: oi.length ? !longsEntrando : null, valor: oiAgora && oi7 ? `OI ${pct((oiAgora / oi7 - 1) * 100)}% em 7 dias` : '—' },
    { id: 'vol', nome: 'Volatilidade diária ≤ 5% (stop não é varrido por ruído)', ok: atrPct <= 5, valor: `ATR ${pct(atrPct)}%` },
  ]

  // ---------------- plano a 2x ----------------
  const stop = Math.max(fundoUlt - 0.25 * a, preco * 0.85)
  const stopPct = (1 - stop / preco) * 100
  const resistencias = [
    Math.max(...v.slice(-60).map((x) => x.h)),
    Math.max(...v.slice(-180).map((x) => x.h)),
    Math.max(...v.slice(-365).map((x) => x.h)),
  ]
    .filter((r) => r > preco * 1.03)
    .sort((x, y) => x - y)
  const alvo = resistencias[0] ?? null
  const alvoPct = alvo ? (alvo / preco - 1) * 100 : null
  const rr = alvoPct != null && stopPct > 0 ? alvoPct / stopPct : null
  const plano: Plano = {
    entrada: preco,
    stop,
    alvo,
    rr,
    liquidacao: preco * (1 - 1 / ALAVANCAGEM + MMR),
    stopPct,
    alvoPct,
    perdaMargem: stopPct * ALAVANCAGEM,
    ganhoMargem: alvoPct != null ? alvoPct * ALAVANCAGEM : null,
    // funding positivo: o long paga
    fundingDia: fMedio != null ? -fMedio * 3 * ALAVANCAGEM : null,
  }

  // ---------------- vetos ----------------
  const vetos: string[] = []
  const nVies = vies.filter((c) => c.ok).length
  if (ctx.regime === 3) vetos.push('Ambiente em deterioração (regime 3): o vento macro sopra contra risco.')
  if (nVies < 4) vetos.push(`A tendência não é de alta: só ${nVies} de ${vies.length} critérios de viés.`)
  if (ctx.termometroBtc != null && ctx.termometroBtc >= 75)
    vetos.push(`BTC na zona de topo histórico do ciclo (termômetro ${Math.round(ctx.termometroBtc)}/100): long alavancado aqui é apostar contra o que o ciclo costuma fazer.`)
  if (ctx.ganancia != null && ctx.ganancia >= 80) vetos.push(`Ganância extrema (Medo & Ganância em ${Math.round(ctx.ganancia)}): é perto de topos que os longs mais apanham.`)
  if (fMedio != null && fMedio > 0.03) vetos.push('Funding positivo forte: longs lotados, terreno de cascata de liquidações (long squeeze).')
  if (esticado >= 2.5) vetos.push('Alta já esticada (2,5 ATR ou mais acima da média de 20): correção costuma vir antes da continuação.')
  if (rsiD != null && rsiD > 70) vetos.push(`RSI diário em ${Math.round(rsiD)}: sobrecomprado.`)
  if (stop <= preco * 0.85) vetos.push('O stop técnico fica a mais de 15% do preço: a 2x isso já é perda de 30% da margem.')

  const nota = {
    vies: Math.round((nVies / vies.length) * 100),
    entrada: Math.round((entrada.filter((c) => c.ok).length / entrada.length) * 100),
    risco: Math.round((risco.filter((c) => c.ok).length / risco.length) * 100),
  }

  let veredito: VereditoLong = 'indefinido'
  let porque = ''
  if (vetos.length) {
    veredito = 'longe'
    porque = vetos[0]
  } else if (
    nota.vies >= 70 &&
    (ctx.regime === 1 || nota.vies >= 85) &&
    nota.entrada >= 66 &&
    nota.risco >= 75 &&
    rr != null &&
    rr >= 2
  ) {
    veredito = 'longar'
    porque = `Tendência de alta (${nota.vies}), entrada boa (${nota.entrada}), derivativos sem longs lotados (${nota.risco}) e alvo ${rr.toLocaleString('pt-BR', { maximumFractionDigits: 1 })}× o risco.`
  } else {
    const falta = [
      nota.vies < 70 && 'viés de alta mais forte',
      ctx.regime !== 1 && nota.vies < 85 && 'ambiente em expansão (ou viés quase unânime)',
      nota.entrada < 66 && 'um ponto de entrada melhor (recuo até a média, sem sobrecompra)',
      nota.risco < 75 && 'derivativos mais limpos',
      (rr == null || rr < 2) && 'alvo de pelo menos 2× o risco',
    ].filter(Boolean)
    porque = `A direção até pode ser de alta, mas falta: ${falta.join('; ')}.`
  }

  return { ativo, preco, vies, entrada, risco, vetos, nota, plano, veredito, porque }
}

export function useLong(ativo: Nativo) {
  const velas = useVelasOhlc(PARES[ativo])
  const deriv = useDerivativos(PARES[ativo])
  const contra = useVelasDiarias(ativo === 'ETH' ? 'ETHBTC' : 'SOLBTC', 200)
  const regime = useRegime()
  const ver = useVeredito()
  const fng = useMedoGanancia()
  const ganancia = ultimo(fng.data?.serie)
  const analise = useMemo(() => {
    if (!velas.data) return null
    return analisarLong(ativo, velas.data, deriv.data, {
      regime: regime.nivel,
      termometroBtc: ver.termometro,
      ganancia,
      contraBtc: ativo === 'BTC' ? undefined : contra.data,
    })
  }, [ativo, velas.data, deriv.data, contra.data, regime.nivel, ver.termometro, ganancia])
  return { analise, carregando: velas.isLoading || deriv.isLoading, erro: (velas.error ?? deriv.error) as Error | null }
}
