import { useState } from 'react'
import { Ban, CircleHelp, TrendingUp } from 'lucide-react'
import { COR, COR_NATIVO } from '../../lib/cores'
import { dinheiro, fixo } from '../../lib/format'
import { sma } from '../../lib/indicators/calc'
import { useVelasOhlc } from '../../lib/indicators/fontes'
import { useLong, type AnaliseLong, type VereditoLong } from '../../lib/indicators/long'
import { ALAVANCAGEM, PARES } from '../../lib/indicators/short'
import type { Serie } from '../../lib/precos'
import type { Nativo } from '../../lib/store'
import { Grafico } from '../../components/Grafico'
import { Aviso, Esqueleto, Painel, Segmentado } from '../../components/ui'
import { Lista, Nota } from './Short'

const ATIVOS: Nativo[] = ['BTC', 'ETH', 'SOL']

// Mesmas cores do Short: a operação alavancada é o lado "perigo"; ficar de fora é o "ok".
const VER: Record<VereditoLong, { texto: string; classe: string; Icone: typeof Ban }> = {
  longar: { texto: 'Dá para longar (2x)', classe: 'perigo', Icone: TrendingUp },
  indefinido: { texto: 'Não dá para dizer', classe: 'neutro', Icone: CircleHelp },
  longe: { texto: 'Fique longe dessa ideia', classe: 'ok', Icone: Ban },
}

export default function Long() {
  const [ativo, setAtivo] = useState<Nativo>('BTC')
  return (
    <>
      <Aviso>
        Long considera sempre <b>{ALAVANCAGEM}x de alavancagem</b> (perpétuo com margem isolada): uma queda de ~50% liquida a posição e o
        funding costuma ser custo para quem está comprado. Não é o mesmo que o veredito lá em cima (compra à vista, em parcelas): aqui é uma
        operação alavancada com stop. Por isso o padrão é <b>"fique longe"</b> — "dá para longar" só aparece quando tendência, ponto de
        entrada e derivativos concordam ao mesmo tempo, e o alvo paga pelo menos 2× o risco.
      </Aviso>

      <div className="grid g3" style={{ marginTop: 14 }}>
        {ATIVOS.map((a) => (
          <CartaoLong key={a} ativo={a} selecionado={ativo === a} onClick={() => setAtivo(a)} />
        ))}
      </div>

      <div className="section-title">
        <h2>Detalhe</h2>
        <Segmentado rotulo="Ativo" valor={ativo} opcoes={ATIVOS.map((a) => ({ valor: a, rotulo: a }))} onChange={setAtivo} />
      </div>
      <Detalhe ativo={ativo} />

      <p className="muted-2" style={{ fontSize: 11.5, marginTop: 12 }}>
        Pesos e limites são pontos de partida, <b>sem backtest</b>: as notas mostram quantos critérios passaram, não probabilidade de lucro.
        Dados: velas diárias e derivativos da Binance, Medo &amp; Ganância, contexto de ciclo e regime das outras abas. Liquidações agregadas
        (CoinGlass) ficam de fora. Não é recomendação de investimento.
      </p>
    </>
  )
}

function CartaoLong({ ativo, selecionado, onClick }: { ativo: Nativo; selecionado: boolean; onClick: () => void }) {
  const { analise: a, carregando } = useLong(ativo)
  const ver = a ? VER[a.veredito] : null
  return (
    <button className={`panel short-cartao${selecionado ? ' sel' : ''}`} onClick={onClick}>
      <div className="short-topo">
        <span className="chip-rede" style={{ ['--cor' as string]: COR_NATIVO[ativo] }}>
          {ativo}
        </span>
        {a && <b className="num">{dinheiro(a.preco)}</b>}
      </div>
      {carregando || !a || !ver ? (
        <Esqueleto h={70} />
      ) : (
        <>
          <div className={`short-veredito ${ver.classe}`}>
            <ver.Icone size={16} /> {ver.texto}
          </div>
          <p className="muted" style={{ fontSize: 12, lineHeight: 1.45 }}>
            {a.porque}
          </p>
          <div className="short-notas">
            <Nota rotulo="Viés de alta" v={a.nota.vies} />
            <Nota rotulo="Entrada" v={a.nota.entrada} />
            <Nota rotulo="Risco ok" v={a.nota.risco} />
          </div>
        </>
      )}
    </button>
  )
}

function Detalhe({ ativo }: { ativo: Nativo }) {
  const { analise: a, carregando, erro } = useLong(ativo)
  const velas = useVelasOhlc(PARES[ativo])
  if (erro && !a) return <Aviso tom="erro">Não consegui os dados da Binance agora: {erro.message}</Aviso>
  if (carregando || !a) return <Esqueleto h={300} />
  const p = a.plano!
  const closes: Serie = (velas.data ?? []).map((x) => [x.t, x.c])
  const desde = Math.floor(Date.now() / 1000) - 180 * 86400
  const ver = VER[a.veredito]

  return (
    <>
      <div className={`short-faixa ${ver.classe}`}>
        <ver.Icone size={18} />
        <div>
          <b>
            {ativo}: {ver.texto}
          </b>
          <div>{a.porque}</div>
        </div>
      </div>

      {a.vetos.length > 0 && (
        <Painel titulo="Por que ficar longe" sub="Qualquer um destes basta">
          <div className="leitura">
            {a.vetos.map((v) => (
              <div key={v} className="leitura-item perigo">
                <Ban size={15} />
                <div>{v}</div>
              </div>
            ))}
          </div>
        </Painel>
      )}

      <div className="grid g3">
        <Lista titulo="Viés: a tendência é de alta?" itens={a.vies} />
        <Lista titulo="Entrada: é um bom ponto agora?" itens={a.entrada} />
        <Lista titulo="Risco: há longs lotados?" itens={a.risco} />
      </div>

      <div className="grid g-1-2">
        <Painel
          titulo={`Se fosse abrir agora (${ALAVANCAGEM}x)`}
          pe="Stop na mínima dos últimos 20 dias − ¼ de ATR (no máximo 15%); alvo na resistência mais próxima (máxima de 60, 180 ou 365 dias) pelo menos 3% acima. Resultados sobre a margem, sem taxas de corretora."
        >
          <div className="detalhes">
            <div>
              <span>Entrada</span>
              <b>{dinheiro(p.entrada)}</b>
            </div>
            <div>
              <span>Stop (invalidação)</span>
              <b className="desce">
                {dinheiro(p.stop)} (−{fixo(p.stopPct, 1)}%)
              </b>
            </div>
            <div>
              <span>Alvo</span>
              <b className="sobe">{p.alvo ? `${dinheiro(p.alvo)} (+${fixo(p.alvoPct, 1)}%)` : 'sem resistência acima'}</b>
            </div>
            <div>
              <span>Retorno ÷ risco</span>
              <b className={p.rr != null && p.rr >= 2 ? 'sobe' : 'desce'}>{p.rr != null ? `${fixo(p.rr, 1)}×` : '—'}</b>
            </div>
            <div>
              <span>Perda na margem se bater o stop</span>
              <b className="desce">−{fixo(p.perdaMargem, 1)}%</b>
            </div>
            <div>
              <span>Ganho na margem se bater o alvo</span>
              <b className="sobe">{p.ganhoMargem != null ? `+${fixo(p.ganhoMargem, 1)}%` : '—'}</b>
            </div>
            <div>
              <span>Liquidação ({ALAVANCAGEM}x isolada)</span>
              <b>
                {dinheiro(p.liquidacao)} (−{fixo((1 - p.liquidacao / p.entrada) * 100, 0)}%)
              </b>
            </div>
            <div>
              <span>Funding por dia, na margem</span>
              <b className={p.fundingDia == null ? '' : p.fundingDia >= 0 ? 'sobe' : 'desce'}>
                {p.fundingDia == null ? '—' : `${p.fundingDia >= 0 ? 'recebe' : 'paga'} ${fixo(Math.abs(p.fundingDia), 3)}%`}
              </b>
            </div>
          </div>
        </Painel>
        <Painel titulo="Preço, médias e níveis do plano" sub="180 dias">
          <div style={{ padding: '4px 6px 0' }}>
            <Grafico
              altura={260}
              desde={desde}
              formato={(x) => dinheiro(x)}
              linhas={[
                { valor: p.stop, cor: COR.critico, rotulo: 'stop' },
                ...(p.alvo ? [{ valor: p.alvo, cor: COR.bom, rotulo: 'alvo' }] : []),
              ]}
              series={[
                { nome: ativo, dados: closes, cor: COR.texto, largura: 2 },
                { nome: 'Média 20', dados: sma(closes, 20), cor: COR.stable, largura: 1 },
                { nome: 'Média 50', dados: sma(closes, 50), cor: COR.eth, largura: 1 },
                { nome: 'Média 200', dados: sma(closes, 200), cor: COR.btc, largura: 1 },
              ]}
            />
          </div>
        </Painel>
      </div>
      <ExplicaRegra a={a} />
    </>
  )
}

function ExplicaRegra({ a }: { a: AnaliseLong }) {
  return (
    <details className="panel short-regra">
      <summary>Como o veredito de long é decidido</summary>
      <div className="explica">
        <p>
          <b>Fique longe</b> se qualquer veto aparecer: ambiente em deterioração (regime 3); menos de 4 critérios de viés; BTC na zona de topo
          do ciclo (termômetro ≥ 75) — vale para ETH e SOL também, que acompanham o BTC; ganância extrema (Medo &amp; Ganância ≥ 80); funding
          muito positivo (longs lotados, acima de 0,03% / 8 h); alta já esticada (2,5 ATR acima da média de 20) ou RSI acima de 70; stop
          técnico a mais de 15%.
        </p>
        <p>
          <b>Dá para longar</b> só com viés ≥ 70 (e regime 1, ou viés ≥ 85), entrada ≥ 66, risco ≥ 75 e alvo de pelo menos 2× o risco.{' '}
          <b>Não dá para dizer</b> é todo o resto: a direção pode até ser de alta, mas falta um ponto de entrada ou a conta não fecha.
        </p>
        <p>
          Para {a.ativo === 'BTC' ? 'o BTC, o critério extra é o preço não estar caro no ciclo (termômetro ≤ 50)' : `${a.ativo}, o critério extra é estar mais forte que o BTC (${a.ativo}/BTC acima da média de 50 dias)`}.
        </p>
      </div>
    </details>
  )
}
