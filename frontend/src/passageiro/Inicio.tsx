import type L from 'leaflet';
import { ArrowRight, BusFront, Crosshair, LocateFixed, LocateOff, MapPin, Search, SlidersHorizontal } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { query } from '../api';
import { AvisoErro, BadgeLinha, Esqueleto, usePagina } from '../componentes/comuns';
import { useAnunciar } from '../estado/Anunciador';
import { useCatalogo } from '../estado/Catalogo';
import { usePreferencias } from '../estado/Preferencias';
import { MENSAGENS_GPS, useLocalizacaoReal } from '../estado/useLocalizacaoReal';
import { usePolling } from '../estado/usePolling';
import { MapaBase, useCamadaOnibus, useCamadaPontos, useCamadaRotas, usePino } from '../mapa/Mapa';
import type { DetalheLinha, PontoComChegadas, RespostaProximos, VeiculoMapa } from '../tipos';
import { distancia, tempoDeChegada, trajetoCurto } from '../util/formato';
import type { Posicao } from '../util/geo';
import { CartaoPonto, LinhaChegada } from './CartaoPonto';
import { LinhasDeMatao } from './LinhasDeMatao';

type TipoBusca = 'linhas' | 'pontos' | 'trajetos';

export function Inicio() {
  const titulo = usePagina('Início');
  const navegar = useNavigate();
  const anunciar = useAnunciar();
  const { linhas, pontos } = useCatalogo();
  const { pino, setPino, filtros, favoritos } = usePreferencias();
  const [mapa, setMapa] = useState<L.Map | null>(null);
  const [consulta, setConsulta] = useState<Posicao>(pino);
  const [termo, setTermo] = useState('');
  const [tipo, setTipo] = useState<TipoBusca>('linhas');
  const [filtroLinhasAberto, setFiltroLinhasAberto] = useState(false);
  const [linhasSelecionadas, setLinhasSelecionadas] = useState<string[] | null>(null);
  const anunciarProxima = useRef(false);
  const estadosAnteriores = useRef(new Map<string, string>());
  const gps = useLocalizacaoReal((p) => {
    anunciarProxima.current = true;
    setPino(p);
  });
  const gpsAtivo = gps.estado === 'ativo' || gps.estado === 'buscando';

  // move o pino na hora; a consulta espera o usuário parar (evita uma requisição por tecla)
  useEffect(() => {
    const id = window.setTimeout(() => setConsulta(pino), 350);
    return () => window.clearTimeout(id);
  }, [pino]);

  const url = `/api/pontos/proximos${query({ lat: consulta.lat, lon: consulta.lon, raio: 800, limite: 3,
    acessivel: filtros.somenteAcessiveis })}`;
  const { dados, erro, carregando } = usePolling<RespostaProximos>(url, 2000);
  const { dados: frota } = usePolling<{ veiculos: VeiculoMapa[] }>('/api/veiculos/mapa', 2000);

  const proximos = dados?.pontos ?? [];
  const destacados = useMemo(() => proximos.map((p) => p.id), [proximos.map((p) => p.id).join(',')]); // eslint-disable-line react-hooks/exhaustive-deps
  const linhaMaisProxima = proximos[0]?.linhas[0]?.linha_id ?? null;
  const linhasVisiveis = useMemo(
    () => new Set(linhasSelecionadas ?? (linhaMaisProxima ? [linhaMaisProxima] : [])),
    [linhasSelecionadas, linhaMaisProxima],
  );
  const pontosMapa = useMemo(() => pontos.filter((p) => destacados.includes(p.id)), [pontos, destacados]);

  useCamadaRotas(mapa, linhas, { visiveis: linhasVisiveis, fraco: true });
  useCamadaPontos(mapa, pontosMapa, { destacados, interativo: false, aoSelecionar: (p) => focarCartao(p.id) });
  useCamadaOnibus(mapa, (frota?.veiculos ?? []).filter((v) => !filtros.somenteAcessiveis || v.acessivel), { visiveis: linhasVisiveis });
  const dadosRef = useRef(dados);
  dadosRef.current = dados;
  usePino(mapa, pino, (p) => {
    gps.desligar(); // mexeu no pino à mão: sai do modo "tempo real"
    anunciarProxima.current = true;
    setPino(p);
  }, () => {
    // Enter no pino: confirma e repete o ponto mais próximo (se a consulta já está em dia)
    const p = dadosRef.current?.pontos[0];
    if (p && !anunciarProxima.current) anunciar(`Localização confirmada. Ponto mais próximo: ${p.nome}, a ${distancia(p.distancia_m ?? 0)}.`);
  });

  // aria-live: anuncia a nova localização (uma vez por mudança) e quando um ônibus passa a "chegando"
  useEffect(() => {
    if (!dados) return;
    if (anunciarProxima.current) {
      anunciarProxima.current = false;
      const p = dados.pontos[0];
      anunciar(p ? `Localização atualizada. Ponto mais próximo: ${p.nome}, a ${distancia(p.distancia_m ?? 0)}.`
        : 'Localização atualizada. Nenhum ponto encontrado por perto.');
    }
    const anteriores = estadosAnteriores.current;
    for (const p of dados.pontos) {
      for (const l of p.linhas) {
        const chave = `${p.id}:${l.linha_id}`;
        const estado = l.fonte === 'ao_vivo' ? tempoDeChegada(l.eta_s).estado : 'sem';
        const antes = anteriores.get(chave);
        if (antes === 'minutos' && (estado === 'chegando' || estado === 'agora')) {
          anunciar(`Linha ${l.numero} chegando ao ponto ${p.nome}.`);
        }
        anteriores.set(chave, estado);
      }
    }
  }, [dados, anunciar]);

  function focarCartao(id: string) {
    const el = document.getElementById(`ponto-${id}`)?.querySelector('button, a') as HTMLElement | null;
    el?.focus();
    el?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }

  function centralizarEm(p: PontoComChegadas) {
    mapa?.setView([p.lat, p.lon], Math.max(mapa.getZoom(), 16), { animate: true });
  }

  function pinoNoCentro() {
    if (!mapa) return;
    const c = mapa.getCenter();
    anunciarProxima.current = true;
    setPino({ lat: +c.lat.toFixed(6), lon: +c.lng.toFixed(6) });
  }

  function buscar(e: FormEvent) {
    e.preventDefault();
    if (!termo.trim()) return;
    navegar(`/busca${query({ q: termo.trim(), tipo })}`);
  }

  function alternarLinhaMapa(id: string) {
    setLinhasSelecionadas((atuais) => {
      const novas = new Set(atuais ?? (linhaMaisProxima ? [linhaMaisProxima] : []));
      if (novas.has(id)) novas.delete(id);
      else novas.add(id);
      return [...novas];
    });
  }

  const filtrosAtivos = filtros.somenteAcessiveis ? ['somente ônibus acessíveis'] : [];

  const avisoGps = `${MENSAGENS_GPS[gps.estado]}${gps.estado === 'ativo' && gps.precisaoM !== null ? ` Precisão de cerca de ${gps.precisaoM} m.` : ''}`;

  return (
    <div className="pagina inicio">
      <div className="inicio-cabecalho">
        <div className="inicio-boas-vindas">
          <div className="inicio-selo"><BusFront aria-hidden="true" size={18} /> Mobilidade urbana · Matão, SP</div>
          <h1 ref={titulo} tabIndex={-1}>Para onde você vai em <span className="cidade">Matão</span>?</h1>
          <p className="inicio-descricao">Encontre seu caminho com informações de linhas, pontos próximos e previsões de chegada.</p>
          <div className="inicio-acoes">
            <Link to="/linhas" className="inicio-explorar">Explorar linhas <ArrowRight aria-hidden="true" size={18} /></Link>
            <span className="inicio-quantidade">{linhas.length} itinerários disponíveis</span>
          </div>
        </div>
        <form role="search" className="busca busca-inicio" onSubmit={buscar} aria-label="Buscar linha, ponto ou trajeto">
          <div className="inicio-busca-cabecalho">
            <span className="inicio-busca-icone"><Search aria-hidden="true" size={20} /></span>
            <div>
              <h2>Planeje sua viagem</h2>
              <p>Busque por linha, ponto ou destino.</p>
            </div>
          </div>
          <label htmlFor="campo-busca" className="sr-only">Linha, ponto ou trajeto</label>
          <div className="campo-com-icone">
            <Search aria-hidden="true" size={20} />
            <input id="campo-busca" type="search" placeholder="Ex.: Azul, Centro ou São José" value={termo}
              onChange={(e) => setTermo(e.target.value)} autoComplete="off" enterKeyHint="search" />
          </div>
          <button type="submit" className="botao primario">Buscar</button>
          <fieldset className="filtro-busca">
            <legend className="sr-only">Buscar por</legend>
            {(['linhas', 'pontos', 'trajetos'] as TipoBusca[]).map((t) => (
              <label key={t} className={`chip${tipo === t ? ' ativo' : ''}`}>
                <input type="radio" name="tipo-busca" value={t} checked={tipo === t} onChange={() => setTipo(t)} />
                {t.charAt(0).toUpperCase() + t.slice(1)}
              </label>
            ))}
          </fieldset>
        </form>
      </div>

      <div className="inicio-grade">
        <div className="coluna-listas">
          <section aria-labelledby="titulo-perto" className="secao">
            <div className="inicio-secao-cabecalho">
              <div>
                <p className="inicio-secao-legenda">Para sua próxima viagem</p>
                <h2 id="titulo-perto">Pontos perto de você</h2>
              </div>
              <span className="inicio-atualizacao"><span aria-hidden="true" /> Atualização automática</span>
            </div>
            {filtrosAtivos.length > 0 && (
              <p className="filtros-ativos">
                Filtros ligados: {filtrosAtivos.join(', ')}. <Link to="/acessibilidade">Mudar</Link>
              </p>
            )}
            <AvisoErro texto={erro} />
            {carregando && !dados ? (
              <Esqueleto linhas={3} />
            ) : proximos.length === 0 ? (
              <p className="vazio">Nenhum ponto encontrado por perto. Tente mover o pino.</p>
            ) : (
              <>
                {dados?.fora_do_raio && <p className="nota">Não há pontos a até 800 m. Este é o mais próximo:</p>}
                <ol className="lista-pontos">
                  {proximos.map((p, i) => (
                    <li key={p.id}>
                      <CartaoPonto ponto={p} ordem={i + 1} aoCentralizar={() => centralizarEm(p)} />
                    </li>
                  ))}
                </ol>
                <p className="nota nota-previsoes">Previsões estimadas e sujeitas a variação.</p>
              </>
            )}
          </section>

          <LinhasDeMatao />
          <Favoritos linhasFav={favoritos.linhas} pontosFav={favoritos.pontos} pino={consulta} />
        </div>

        <section className="bloco-mapa" aria-labelledby="titulo-local">
          <div className="mapa-cabecalho">
            <div>
              <p className="inicio-secao-legenda">Explore ao redor</p>
              <h2 id="titulo-local"><MapPin aria-hidden="true" size={19} /> Sua localização</h2>
            </div>
            <button type="button" className="botao secundario inicio-filtro-toggle"
              aria-expanded={filtroLinhasAberto} aria-controls="filtro-linhas-inicio"
              onClick={() => setFiltroLinhasAberto((aberto) => !aberto)}>
              <SlidersHorizontal aria-hidden="true" size={18} />
              Filtrar linhas
              <span>{linhasVisiveis.size}/{linhas.length}</span>
            </button>
          </div>
          {filtroLinhasAberto && (
            <fieldset id="filtro-linhas-inicio" className="inicio-filtro-linhas">
              <legend>Linhas visíveis no mapa</legend>
              <div className="inicio-filtro-acoes">
                <button type="button" onClick={() => setLinhasSelecionadas(linhaMaisProxima ? [linhaMaisProxima] : [])}
                  disabled={!linhaMaisProxima}>Só a mais próxima</button>
                <button type="button" onClick={() => setLinhasSelecionadas(linhas.map((l) => l.id))}>Todas</button>
                <button type="button" onClick={() => setLinhasSelecionadas([])}>Limpar</button>
              </div>
              <div className="inicio-filtro-opcoes">
                {linhas.map((l) => (
                  <label key={l.id} className="inicio-filtro-opcao">
                    <input type="checkbox" checked={linhasVisiveis.has(l.id)} onChange={() => alternarLinhaMapa(l.id)} />
                    <BadgeLinha numero={l.numero} cor={l.cor} corNome={l.cor_nome} nome={l.nome} />
                    <span>{trajetoCurto(l.nome)}</span>
                  </label>
                ))}
              </div>
            </fieldset>
          )}
          <div className="mapa-moldura">
            <MapaBase rotulo="Mapa de Matão com linhas selecionadas e pontos próximos da sua localização" className="mapa-compacto" aoPronto={setMapa} zoom={15} centro={[pino.lat, pino.lon]} />
            <span className={`selo-simulado${gps.estado === 'ativo' ? ' ao-vivo' : ''}`}>
              {gps.estado === 'ativo' ? <LocateFixed aria-hidden="true" size={16} /> : <MapPin aria-hidden="true" size={16} />}
              {gps.estado === 'ativo' ? 'Sua localização em tempo real' : 'Localização escolhida no mapa'}
            </span>
          </div>
          <div className="mapa-acoes">
            <button type="button" className={`botao ${gpsAtivo ? 'secundario' : 'primario'} largo`}
              aria-pressed={gpsAtivo} onClick={gpsAtivo ? gps.desligar : gps.ligar}>
              {gpsAtivo ? <LocateOff aria-hidden="true" size={20} /> : <LocateFixed aria-hidden="true" size={20} />}
              {gpsAtivo ? 'Parar de usar minha localização' : 'Usar minha localização'}
            </button>
            <button type="button" className="botao secundario" onClick={pinoNoCentro}>
              <Crosshair aria-hidden="true" size={20} /> Colocar pino no centro do mapa
            </button>
          </div>
          {avisoGps && (
            <p className={`ajuda-mapa${gps.estado === 'negado' || gps.estado === 'indisponivel' || gps.estado === 'fora' ? ' aviso-gps' : ''}`} role="status">
              {avisoGps}
            </p>
          )}
          <p className="ajuda-mapa" id="ajuda-pino">
            Sem GPS? Toque no mapa ou arraste o pino. Pelo teclado: Tab até o pino e use as setas (Shift anda 100 m). Sua posição não é gravada.
          </p>
        </section>
      </div>
    </div>
  );
}

function Favoritos({ linhasFav, pontosFav, pino }: { linhasFav: string[]; pontosFav: string[]; pino: Posicao }) {
  return (
    <section aria-labelledby="titulo-fav" className="secao">
      <h2 id="titulo-fav">Favoritos</h2>
      {!linhasFav.length && !pontosFav.length ? (
        <p className="vazio">Toque na estrela (★) de uma linha ou de um ponto para guardar aqui.</p>
      ) : (
        <ul className="lista-favoritos">
          {linhasFav.map((id) => <FavoritoLinha key={`l-${id}`} id={id} pino={pino} />)}
          {pontosFav.map((id) => <FavoritoPonto key={`p-${id}`} id={id} />)}
        </ul>
      )}
    </section>
  );
}

function FavoritoLinha({ id, pino }: { id: string; pino: Posicao }) {
  const { linhaPorId } = useCatalogo();
  const { filtros } = usePreferencias();
  const linha = linhaPorId.get(id);
  const { dados } = usePolling<DetalheLinha>(linha ? `/api/linhas/${id}/detalhe${query({ lat: pino.lat, lon: pino.lon, acessivel: filtros.somenteAcessiveis })}` : null, 4000);
  if (!linha) return null;
  return (
    <li className="cartao favorito-linha">
      <p className="favorito-titulo">
        <BadgeLinha numero={linha.numero} cor={linha.cor} corNome={linha.cor_nome} nome={linha.nome} />
        <Link to={`/linha/${id}${dados?.ponto ? `?ponto=${dados.ponto.id}` : ''}`}>{trajetoCurto(linha.nome)}</Link>
      </p>
      {dados?.previsao && dados.ponto && (
        <ul className="lista-chegadas compacta" aria-label={`Previsão no ponto ${dados.ponto.nome}`}>
          <LinhaChegada l={dados.previsao} pontoId={dados.ponto.id} />
        </ul>
      )}
      {dados?.ponto && <p className="nota">No ponto {dados.ponto.nome} · sujeito a variação</p>}
    </li>
  );
}

function FavoritoPonto({ id }: { id: string }) {
  const { filtros } = usePreferencias();
  const { dados } = usePolling<PontoComChegadas>(`/api/pontos/${id}${query({ acessivel: filtros.somenteAcessiveis })}`, 3000);
  if (!dados) return null;
  return (
    <li>
      <CartaoPonto ponto={dados} idTitulo={`fav-ponto-${id}`} />
    </li>
  );
}
