import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { Minus, Plus } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { useCatalogo } from '../estado/Catalogo';
import type { Linha, Ponto, VeiculoMapa } from '../tipos';
import { textoLotacao, tracoDoPadrao } from '../util/formato';
import { CENTRO_MATAO, deslocar, type Posicao } from '../util/geo';
import './mapa.css';

// ícones Lucide (mesma família do resto do app) em SVG puro, porque o Leaflet recebe HTML em texto
const svg = (tam: number, corpo: string, classe = '') =>
  `<svg class="${classe}" xmlns="http://www.w3.org/2000/svg" width="${tam}" height="${tam}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${corpo}</svg>`;
const BUS_FRONT = '<path d="M4 6 2 7"/><path d="M10 6h4"/><path d="m22 7-2-1"/><rect width="16" height="16" x="4" y="3" rx="2"/><path d="M4 11h16"/><path d="M8 15h.01"/><path d="M16 15h.01"/><path d="M6 19v2"/><path d="M18 21v-2"/>';
const ICONE_ONIBUS = svg(16, BUS_FRONT);
const ACESSIVEL = '<circle cx="16" cy="4" r="1"/><path d="m18 19 1-7-6 1"/><path d="m5 8 3-3 5.5 3-2.36 3.5"/><path d="M4.24 14.5a5 5 0 0 0 6.88 6"/><path d="M13.76 17.5a5 5 0 0 0-6.88-6"/>';
const ICONE_ACESSIVEL = `<span class="onibus-acess">${svg(11, ACESSIVEL)}</span>`;
// selo de "pausa" do ônibus parado no ponto
const ICONE_PAUSA = `<span class="onibus-pausa">${svg(9, '<rect x="6" y="4" width="4" height="16" rx="1"/><rect x="14" y="4" width="4" height="16" rx="1"/>')}</span>`;
// ponto = placa quadrada com um abrigo (cobertura, dois pilares e banco), poucos traços para ler em 16 px
const ICONE_PONTO = svg(16, '<path fill="currentColor" d="M3 8V7l3-3h12l3 3v1z"/><path d="M5 8v12"/><path d="M19 8v12"/><path d="M9 15h6"/>');
const esc = (t: string) => t.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** Frase do estado do ônibus em relação aos pontos (tooltip, folha e lista). */
export function textoEstado(v: VeiculoMapa): string | null {
  const p = v.estado_ponto ?? '';
  switch (v.estado) {
    case 'parado_no_ponto': return `Parado no ponto ${p}`.trim();
    case 'chegando': return `Chegando ao ponto ${p}`.trim();
    case 'saindo': return `Saiu do ponto ${p}`.trim();
    case 'em_movimento': return 'Em movimento';
    default: return null;
  }
}

/** Balão do ônibus sempre inteiro dentro do mapa: acima, abaixo ou ao lado do ícone, encostando na borda se preciso. */
function ajustarDica(m: L.Marker, mapa: L.Map) {
  const dica = m.getTooltip();
  const el = dica?.getElement();
  if (!dica || !el || !m.isTooltipOpen()) return;
  const FOLGA = 8, AFASTA = 22; // margem da borda; distância do centro do ícone (inclui os 6 px da seta)
  let { x: largura, y: altura } = mapa.getSize();
  // tela larga: o painel de detalhes cobre a direita do mapa (no celular ele cobre embaixo e o CSS esconde o balão)
  const painel = document.querySelector('.folha')?.getBoundingClientRect();
  const livre = painel ? painel.left - mapa.getContainer().getBoundingClientRect().left : 0;
  if (livre > 320) largura = Math.min(largura, livre);
  // mapa baixo (Início no celular): letra menor e balão mais largo, sem perder informação
  el.classList.remove('compacta');
  if (el.offsetHeight > altura - 2 * FOLGA) el.classList.add('compacta');
  const w = el.offsetWidth, h = el.offsetHeight;
  // ônibus parado no ponto é desenhado deslocado (mapa.css): o balão acompanha
  const desvio = m.getElement()?.querySelector('.estado-parado_no_ponto') ? 15 : 0;
  const p = mapa.latLngToContainerPoint(m.getLatLng()).add([desvio, -desvio]);
  const direcao = p.y - AFASTA - h >= FOLGA ? 'top'
    : p.y + AFASTA + h <= altura - FOLGA ? 'bottom'
    : p.x < largura / 2 ? 'right' : 'left';
  const esquerda = direcao === 'right' ? p.x + AFASTA : direcao === 'left' ? p.x - AFASTA - w : p.x - w / 2;
  const topo = direcao === 'top' ? p.y - AFASTA - h : direcao === 'bottom' ? p.y + AFASTA : p.y - h / 2;
  const prender = (v: number, max: number) => Math.max(FOLGA, Math.min(v, max - FOLGA));
  const dx = prender(esquerda, largura - w) - esquerda;
  const dy = prender(topo, altura - h) - topo;
  const base = { top: [0, -16], bottom: [0, 16], right: [16, 0], left: [-16, 0] }[direcao];
  // a seta continua apontando para o ônibus mesmo com o balão empurrado para dentro
  const seta = (d: number, tam: number) => `${Math.max(14 - tam / 2, Math.min(-d, tam / 2 - 14))}px`;
  el.style.setProperty('--seta-x', seta(dx, w));
  el.style.setProperty('--seta-y', seta(dy, h));
  dica.options.direction = direcao;
  dica.options.offset = [desvio + base[0] + dx, -desvio + base[1] + dy];
  dica.update();
}

const reduzMovimento = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

/**
 * Mapa base OpenStreetMap, dessaturado por CSS (visual claro e discreto) para as cores das linhas se destacarem.
 * Zoom e créditos ficam numa faixa ABAIXO do mapa: controles por cima do mapa cobririam marcadores
 * (alvos de toque encobertos, WCAG 2.5.8).
 */
export function MapaBase({ rotulo, className, aoPronto, zoom = 14, centro = CENTRO_MATAO }: {
  rotulo: string; className?: string; aoPronto: (m: L.Map | null) => void; zoom?: number; centro?: [number, number];
}) {
  const div = useRef<HTMLDivElement>(null);
  const mapaRef = useRef<L.Map | null>(null);
  useEffect(() => {
    if (!div.current) return;
    const mapa = L.map(div.current, { zoomControl: false, attributionControl: false, zoomAnimation: !reduzMovimento(),
      fadeAnimation: !reduzMovimento(), markerZoomAnimation: !reduzMovimento() }).setView(centro, zoom);
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19 }).addTo(mapa);
    const container = mapa.getContainer();
    // mapa afastado: pontos viram marquinhas pequenas (menos poluição); de perto mostram o ícone inteiro
    const marcarDistancia = () => container.classList.toggle('mapa-longe', mapa.getZoom() < 15);
    marcarDistancia();
    mapa.on('zoomend', marcarDistancia);
    container.setAttribute('role', 'region');
    container.setAttribute('aria-label', rotulo);
    mapaRef.current = mapa;
    aoPronto(mapa);
    const observador = new ResizeObserver(() => mapa.invalidateSize());
    observador.observe(div.current);
    return () => {
      observador.disconnect();
      aoPronto(null);
      mapaRef.current = null;
      mapa.remove();
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="mapa-wrap">
      <div ref={div} className={`mapa ${className ?? ''}`} />
      <div className="mapa-rodape">
        <span className="creditos">
          © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">colaboradores do OpenStreetMap</a> · <a href="https://leafletjs.com" target="_blank" rel="noreferrer">Leaflet</a>
        </span>
        <span className="zoom">
          <button type="button" className="botao-icone" onClick={() => mapaRef.current?.zoomIn()} aria-label="Aproximar o mapa"><Plus aria-hidden="true" size={20} /></button>
          <button type="button" className="botao-icone" onClick={() => mapaRef.current?.zoomOut()} aria-label="Afastar o mapa"><Minus aria-hidden="true" size={20} /></button>
        </span>
      </div>
    </div>
  );
}

/** Enter ou Espaço num marcador focado equivale ao clique (o Leaflet só deixa o marcador focável). */
function ativarPorTeclado(m: L.Marker) {
  const el = m.getElement();
  if (!el) return;
  el.addEventListener('keydown', (ev) => {
    if (ev.key === 'Enter' || ev.key === ' ') {
      ev.preventDefault();
      ev.stopPropagation();
      m.fire('click');
    }
  });
}

/** Traçado das linhas: contorno branco + cor da linha + padrão (contínuo, tracejado, pontilhado, traço-ponto). */
export function useCamadaRotas(mapa: L.Map | null, linhas: Linha[], opcoes: { visiveis?: Set<string>; destaque?: string | null; fraco?: boolean } = {}) {
  const { visiveis, destaque, fraco } = opcoes;
  const chaveVisiveis = visiveis ? [...visiveis].sort().join(',') : '*';
  useEffect(() => {
    if (!mapa) return;
    const grupo = L.layerGroup().addTo(mapa);
    for (const linha of linhas) {
      if (!linha.rota || linha.rota.length < 2) continue;
      if (visiveis && !visiveis.has(linha.id)) continue;
      const apagada = destaque && destaque !== linha.id;
      const opacidade = apagada ? 0.25 : fraco ? 0.75 : 1;
      L.polyline(linha.rota, { color: '#FFFFFF', weight: 9, opacity: opacidade, interactive: false, lineCap: 'round' }).addTo(grupo);
      L.polyline(linha.rota, {
        color: linha.cor, weight: 5, opacity: opacidade, interactive: false,
        dashArray: tracoDoPadrao(linha.padrao), lineCap: 'round', lineJoin: 'round',
      }).addTo(grupo);
    }
    return () => {
      grupo.remove();
    };
  }, [mapa, linhas, chaveVisiveis, destaque, fraco]); // eslint-disable-line react-hooks/exhaustive-deps
}

/** Marcadores de ponto. Interativos = focáveis (Tab) com nome acessível; Enter abre o ponto. */
export function useCamadaPontos(mapa: L.Map | null, pontos: Ponto[], opcoes: {
  destacados?: string[]; aoSelecionar?: (p: Ponto) => void; interativo?: boolean; selecionado?: string | null; mostrarDesativados?: boolean;
  /** ponto id → cor da linha do ônibus parado nele (anel na cor da linha em volta do ponto) */
  paradas?: Map<string, string>;
} = {}) {
  const { destacados = [], aoSelecionar, interativo = true, selecionado, mostrarDesativados = false, paradas } = opcoes;
  const callback = useRef(aoSelecionar);
  callback.current = aoSelecionar;
  const chave = destacados.join(',');
  const elementos = useRef(new Map<string, HTMLElement>());
  const chaveParadas = paradas ? [...paradas].map(([id, cor]) => `${id}=${cor}`).sort().join(',') : '';
  useEffect(() => {
    if (!mapa) return;
    const grupo = L.layerGroup().addTo(mapa);
    elementos.current.clear();
    const alvos: { m: L.Marker; el: HTMLElement; prioridade: number }[] = [];
    for (const p of pontos) {
      if (p.status !== 'operando' && !mostrarDesativados) continue;
      const ordem = destacados.indexOf(p.id);
      const destaque = ordem >= 0;
      const sel = selecionado === p.id;
      const html = `<span class="ponto-marcador${destaque ? ' destaque' : ''}${sel ? ' selecionado' : ''}">${destaque ? ordem + 1 : ICONE_PONTO}</span>`;
      const tamanho = destaque || sel ? 30 : 24;
      const ativo = interativo || destaque;
      const m = L.marker([p.lat, p.lon], {
        icon: L.divIcon({ html, className: 'ponto-icone', iconSize: [tamanho, tamanho], iconAnchor: [tamanho / 2, tamanho / 2] }),
        interactive: ativo, keyboard: ativo, title: '', zIndexOffset: destaque || sel ? 950 : 900,
      }).addTo(grupo);
      const el = m.getElement();
      if (el) {
        if (el.firstElementChild) elementos.current.set(p.id, el.firstElementChild as HTMLElement);
        if (ativo) {
          el.setAttribute('role', 'button');
          el.setAttribute('aria-label', `Ponto ${p.nome}${destaque ? `, número ${ordem + 1} da lista` : ''}. Linhas ${p.linhas_atendidas.join(', ')}.`);
        } else {
          el.setAttribute('aria-hidden', 'true');
        }
      }
      if (ativo) {
        m.on('click', () => callback.current?.(p));
        ativarPorTeclado(m);
        if (el) alvos.push({ m, el, prioridade: sel ? 0 : destaque ? 1 : 2 });
      }
    }
    // alvos de toque de 24 px não podem se sobrepor (WCAG 2.5.8): o ponto encoberto fica só visual até aproximar o mapa
    alvos.sort((a, b) => a.prioridade - b.prioridade);
    const liberarAlvos = () => {
      const ocupados: L.Point[] = [];
      for (const { m, el } of alvos) {
        const c = mapa.latLngToLayerPoint(m.getLatLng());
        const livre = ocupados.every((o) => Math.max(Math.abs(o.x - c.x), Math.abs(o.y - c.y)) >= 25);
        if (livre) ocupados.push(c);
        el.classList.toggle('leaflet-interactive', livre);
        if (livre) {
          el.setAttribute('tabindex', '0');
          el.setAttribute('role', 'button');
          el.removeAttribute('aria-hidden');
        } else {
          el.removeAttribute('tabindex');
          el.removeAttribute('role');
          el.setAttribute('aria-hidden', 'true');
        }
      }
    };
    liberarAlvos();
    mapa.on('zoomend', liberarAlvos);
    return () => {
      mapa.off('zoomend', liberarAlvos);
      grupo.remove();
    };
  }, [mapa, pontos, chave, interativo, selecionado, mostrarDesativados]); // eslint-disable-line react-hooks/exhaustive-deps
  // depois de criar os marcadores: muda só a classe dos pontos (sem recriar a cada 2 s, o foco do teclado não se perde)
  useEffect(() => {
    for (const [id, el] of elementos.current) {
      const cor = paradas?.get(id);
      el.classList.toggle('com-onibus', !!cor);
      if (cor) el.style.setProperty('--cor-parada', cor);
    }
  }, [chaveParadas, mapa, pontos, chave, interativo, selecionado, mostrarDesativados]); // eslint-disable-line react-hooks/exhaustive-deps
}

/**
 * Ônibus em movimento: ícone na cor da linha com o número. Só ônibus com sinal recente ("ao vivo").
 * Clicáveis com mouse/toque, mas fora da ordem do Tab: alvos que andam a cada 2 s e se sobrepõem
 * atrapalham o teclado (WCAG 2.5.8). A mesma função existe em lista ("Ver em lista" / tabela da frota).
 */
export function useCamadaOnibus(mapa: L.Map | null, veiculos: VeiculoMapa[], opcoes: {
  visiveis?: Set<string>; aoSelecionar?: (v: VeiculoMapa) => void; interativo?: boolean; selecionado?: string | null;
} = {}) {
  const { visiveis, aoSelecionar, interativo = false, selecionado } = opcoes;
  const marcadores = useRef(new Map<string, L.Marker>());
  const callback = useRef(aoSelecionar);
  callback.current = aoSelecionar;
  const veiculosRef = useRef(veiculos);
  veiculosRef.current = veiculos;
  const { linhaPorId } = useCatalogo();

  useEffect(() => {
    if (!mapa) return;
    const atuais = marcadores.current;
    const vistos = new Set<string>();
    for (const v of veiculos) {
      if (!v.ao_vivo) continue;
      if (visiveis && !visiveis.has(v.linha_id)) continue;
      vistos.add(v.id);
      const parado = v.estado === 'parado_no_ponto';
      const conteudo = `${ICONE_ONIBUS}${v.acessivel ? ICONE_ACESSIVEL : ''}${parado ? ICONE_PAUSA : ''}`;
      const linha = linhaPorId.get(v.linha_id);
      const estado = textoEstado(v);
      // dados vêm da API (nomes cadastrados pelo gestor): escapados antes de virar HTML
      const dica = `<strong><span class="dica-cor" style="background:${esc(v.cor)}"></span>Linha ${esc(v.numero)}</strong>`
        + (linha ? `<span>${esc(linha.nome)}</span>` : '')
        + `<span>Ônibus ${esc(v.id)}</span>`
        + (estado ? `<span class="dica-estado dica-${esc(v.estado ?? '')}">${esc(estado)}</span>` : '')
        + (v.proximo_ponto && !(v.estado === 'chegando' && v.estado_ponto_id === v.proximo_ponto_id)
          ? `<span>Próximo ponto: ${esc(v.proximo_ponto)}</span>` : '')
        + (v.lotacao ? `<span>${esc(textoLotacao(v.lotacao).replace(/^l/, 'L'))}${v.passageiros != null ? ` · ${v.passageiros} passageiros` : ''}</span>` : '')
        + `<span class="dica-acess">${v.acessivel ? `${svg(13, ACESSIVEL)} Acessível (elevador ou rampa)` : 'Sem elevador ou rampa'}</span>`;
      const classe = `onibus-marcador${selecionado === v.id ? ' selecionado' : ''}${v.estado ? ` estado-${v.estado}` : ''}`;
      let m = atuais.get(v.id);
      if (!m) {
        m = L.marker([v.lat, v.lon], {
          icon: L.divIcon({ html: `<span class="${classe}" style="background:${v.cor}">${conteudo}</span>`, className: 'onibus-icone', iconSize: [30, 30], iconAnchor: [15, 15] }),
          // interativo sempre (para o tooltip do hover); fora do Tab, como antes
          interactive: true, keyboard: false, zIndexOffset: 800, title: '',
        }).addTo(mapa);
        m.bindTooltip(dica, { direction: 'top', offset: [0, -16], className: 'dica-onibus', opacity: 1 });
        const marcador = m;
        m.on('tooltipopen', () => ajustarDica(marcador, mapa));
        const id = v.id;
        if (interativo) {
          m.on('click', () => {
            const atual = veiculosRef.current.find((x) => x.id === id);
            if (atual) callback.current?.(atual);
          });
        }
        atuais.set(v.id, m);
      } else {
        m.setLatLng([v.lat, v.lon]);
        if (m.getTooltip()?.getContent() !== dica) m.setTooltipContent(dica);
        ajustarDica(m, mapa);
      }
      // atualiza o conteúdo sem recriar o elemento (o foco do teclado não se perde a cada 2 s)
      const el = m.getElement();
      if (el) {
        const interno = el.firstElementChild as HTMLElement | null;
        if (interno) {
          if (interno.className !== classe) interno.className = classe;
          if (interno.dataset.k !== conteudo) {
            interno.innerHTML = conteudo;
            interno.dataset.k = conteudo;
          }
          interno.style.background = v.cor;
        }
        el.setAttribute('aria-hidden', 'true');
      }
    }
    for (const [id, m] of atuais) {
      if (!vistos.has(id)) {
        m.remove();
        atuais.delete(id);
      }
    }
  }, [mapa, veiculos, visiveis, interativo, selecionado, linhaPorId]);

  // zoom pela roda: o deslize de 1,9 s dos ônibus brigava com a animação de zoom do Leaflet e os
  // ícones ficavam parados até o próximo clique. Desliga o deslize no zoom e reposiciona ao terminar.
  useEffect(() => {
    if (!mapa) return;
    const el = mapa.getContainer();
    const inicio = () => el.classList.add('zoomeando');
    const fim = () => {
      for (const m of marcadores.current.values()) m.setLatLng(m.getLatLng());
      requestAnimationFrame(() => el.classList.remove('zoomeando'));
    };
    mapa.on('zoomstart', inicio);
    mapa.on('zoomend', fim);
    return () => {
      mapa.off('zoomstart', inicio);
      mapa.off('zoomend', fim);
    };
  }, [mapa]);

  // arrastar, aproximar ou redimensionar o mapa muda o espaço disponível para o balão aberto
  useEffect(() => {
    if (!mapa) return;
    const reajustar = () => { for (const m of marcadores.current.values()) ajustarDica(m, mapa); };
    mapa.on('move zoomend resize', reajustar);
    return () => { mapa.off('move zoomend resize', reajustar); };
  }, [mapa]);

  useEffect(() => () => {
    for (const m of marcadores.current.values()) m.remove();
    marcadores.current.clear();
  }, [mapa]);
}

const PASSO_M = 25;
const PASSO_LONGO_M = 100;

/**
 * Pino "Você está aqui" (localização SIMULADA). Move por toque no mapa, arraste ou teclado:
 * Tab até o pino, setas movem ~25 m (Shift: ~100 m) e Enter confirma — alternativa ao arraste (WCAG 2.5.7).
 */
export function usePino(mapa: L.Map | null, pino: Posicao, aoMover: (p: Posicao) => void, aoConfirmar: () => void, moverPorToque = true) {
  const marcador = useRef<L.Marker | null>(null);
  const posicao = useRef(pino);
  posicao.current = pino;
  const mover = useRef(aoMover);
  mover.current = aoMover;
  const confirmar = useRef(aoConfirmar);
  confirmar.current = aoConfirmar;

  useEffect(() => {
    if (!mapa) return;
    const icone = L.divIcon({
      className: 'pino-icone',
      html: '<span class="pino"><svg viewBox="0 0 24 32" width="30" height="40" aria-hidden="true"><path d="M12 1C6 1 1.5 5.4 1.5 11.2 1.5 19 12 31 12 31s10.5-12 10.5-19.8C22.5 5.4 18 1 12 1z" fill="#111827" stroke="#fff" stroke-width="2"/><circle cx="12" cy="11" r="4.2" fill="#fff"/></svg></span>',
      iconSize: [44, 48], iconAnchor: [22, 44],
    });
    const m = L.marker([posicao.current.lat, posicao.current.lon], { icon: icone, draggable: true, keyboard: false, zIndexOffset: 1000, autoPan: true }).addTo(mapa);
    marcador.current = m;
    const el = m.getElement()!;
    el.tabIndex = 0;
    el.setAttribute('role', 'application');
    el.setAttribute('aria-roledescription', 'pino de localização');
    el.setAttribute('aria-label', 'Você está aqui (localização simulada). Use as setas para mover o pino; com Shift ele anda mais rápido. Enter confirma.');
    const aoTeclar = (ev: KeyboardEvent) => {
      const passo = ev.shiftKey ? PASSO_LONGO_M : PASSO_M;
      const deslocamentos: Record<string, [number, number]> = {
        ArrowUp: [0, passo], ArrowDown: [0, -passo], ArrowLeft: [-passo, 0], ArrowRight: [passo, 0],
      };
      if (ev.key in deslocamentos) {
        ev.preventDefault();
        ev.stopPropagation();
        const [l, n] = deslocamentos[ev.key];
        const nova = deslocar(posicao.current, l, n);
        m.setLatLng([nova.lat, nova.lon]);
        mapa.panInside([nova.lat, nova.lon], { padding: [40, 40], animate: !reduzMovimento() });
        mover.current(nova);
      } else if (ev.key === 'Enter' || ev.key === ' ') {
        ev.preventDefault();
        ev.stopPropagation();
        confirmar.current();
      }
    };
    el.addEventListener('keydown', aoTeclar);
    m.on('dragend', () => {
      const ll = m.getLatLng();
      mover.current({ lat: +ll.lat.toFixed(6), lon: +ll.lng.toFixed(6) });
      confirmar.current();
    });
    const aoClicar = (e: L.LeafletMouseEvent) => {
      const nova = { lat: +e.latlng.lat.toFixed(6), lon: +e.latlng.lng.toFixed(6) };
      m.setLatLng(e.latlng);
      mover.current(nova);
      confirmar.current();
    };
    if (moverPorToque) mapa.on('click', aoClicar);
    return () => {
      el.removeEventListener('keydown', aoTeclar);
      mapa.off('click', aoClicar);
      m.remove();
      marcador.current = null;
    };
  }, [mapa, moverPorToque]);

  // sincroniza quando o pino muda por fora (botão "colocar no centro")
  useEffect(() => {
    const m = marcador.current;
    if (!m) return;
    const ll = m.getLatLng();
    if (Math.abs(ll.lat - pino.lat) > 1e-7 || Math.abs(ll.lng - pino.lon) > 1e-7) m.setLatLng([pino.lat, pino.lon]);
  }, [pino]);
}
