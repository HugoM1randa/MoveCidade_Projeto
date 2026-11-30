import { ArrowRight, BusFront, Clock3, MapPinned, Search, X } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { AvisoErro, BadgeLinha, Esqueleto, usePagina } from '../componentes/comuns';
import { useCatalogo } from '../estado/Catalogo';
import type { Linha } from '../tipos';
import { distancia, trajetoCurto } from '../util/formato';

interface GrupoLinhas {
  nome: string;
  cor: string;
  linhas: Linha[];
}

const ORDEM_CORES = ['azul', 'verde', 'vermelha'];

export function Linhas() {
  const titulo = usePagina('Linhas');
  const { linhas, carregado, erro, recarregar } = useCatalogo();
  const [termo, setTermo] = useState('');
  const [corAtiva, setCorAtiva] = useState('todas');

  const grupos = useMemo(() => {
    const gruposPorCor = new Map<string, GrupoLinhas>();
    for (const linha of linhas) {
      const grupo = gruposPorCor.get(linha.cor_nome) ?? { nome: linha.cor_nome, cor: linha.cor, linhas: [] };
      grupo.linhas.push(linha);
      gruposPorCor.set(linha.cor_nome, grupo);
    }

    const busca = termo.trim().toLocaleLowerCase('pt-BR');
    return [...gruposPorCor.values()]
      .sort((a, b) => {
        const indiceA = ORDEM_CORES.indexOf(a.nome.toLocaleLowerCase('pt-BR'));
        const indiceB = ORDEM_CORES.indexOf(b.nome.toLocaleLowerCase('pt-BR'));
        return (indiceA < 0 ? ORDEM_CORES.length : indiceA) - (indiceB < 0 ? ORDEM_CORES.length : indiceB)
          || a.nome.localeCompare(b.nome, 'pt-BR');
      })
      .map((grupo) => ({
        ...grupo,
        linhas: grupo.linhas
          .filter((linha) => corAtiva === 'todas' || linha.cor_nome === corAtiva)
          .filter((linha) => !busca || [
            linha.numero, linha.cor_nome, linha.nome, linha.origem, linha.destino,
          ].some((campo) => campo.toLocaleLowerCase('pt-BR').includes(busca)))
          .sort((a, b) => a.destino.localeCompare(b.destino, 'pt-BR')),
      }))
      .filter((grupo) => grupo.linhas.length > 0);
  }, [linhas, termo, corAtiva]);

  const nomesCores = useMemo(
    () => [...new Set(linhas.map((linha) => linha.cor_nome))].sort((a, b) => {
      const indiceA = ORDEM_CORES.indexOf(a.toLocaleLowerCase('pt-BR'));
      const indiceB = ORDEM_CORES.indexOf(b.toLocaleLowerCase('pt-BR'));
      return (indiceA < 0 ? ORDEM_CORES.length : indiceA) - (indiceB < 0 ? ORDEM_CORES.length : indiceB)
        || a.localeCompare(b, 'pt-BR');
    }),
    [linhas],
  );
  const totalFiltrado = grupos.reduce((total, grupo) => total + grupo.linhas.length, 0);

  if (!carregado && !erro) {
    return <div className="pagina"><h1 ref={titulo} tabIndex={-1}>Linhas de ônibus</h1><Esqueleto linhas={4} /></div>;
  }

  if (!carregado && erro) {
    return (
      <div className="pagina linhas-pagina">
        <h1 ref={titulo} tabIndex={-1}>Linhas de ônibus</h1>
        <AvisoErro texto={erro} />
        <button type="button" className="botao secundario" onClick={recarregar}>Tentar novamente</button>
      </div>
    );
  }

  return (
    <div className="pagina linhas-pagina">
      <section className="linhas-hero" aria-labelledby="titulo-linhas-pagina">
        <div className="linhas-hero-icone" aria-hidden="true"><BusFront size={24} /></div>
        <p className="linhas-sobretitulo">Transporte urbano · Matão, SP</p>
        <h1 ref={titulo} id="titulo-linhas-pagina" tabIndex={-1}>Encontre sua linha</h1>
        <p>Consulte os itinerários, horários e previsões para planejar seu caminho pela cidade.</p>
        <div className="linhas-resumo" aria-label={`${nomesCores.length} cores de linha e ${linhas.length} itinerários`}>
          <span><strong>{nomesCores.length}</strong> cores de linha</span>
          <span aria-hidden="true" className="linhas-resumo-ponto">·</span>
          <span><strong>{linhas.length}</strong> itinerários</span>
        </div>
      </section>

      <AvisoErro texto={erro} />

      <section className="catalogo-linhas" aria-label="Catálogo de linhas">
        <div className="catalogo-controles">
          <label className="campo-busca-linhas" htmlFor="buscar-linha">
            <Search aria-hidden="true" size={20} />
            <span className="sr-only">Buscar por linha, bairro ou destino</span>
            <input
              id="buscar-linha"
              type="search"
              placeholder="Ex.: linha, bairro ou destino"
              value={termo}
              onChange={(evento) => setTermo(evento.target.value)}
            />
            {termo && (
              <button type="button" className="limpar-busca-linhas" onClick={() => setTermo('')} aria-label="Limpar busca">
                <X aria-hidden="true" size={18} />
              </button>
            )}
          </label>

          <div className="filtros-linhas" role="group" aria-label="Filtrar por cor da linha">
            <button type="button" className={corAtiva === 'todas' ? 'ativo' : ''} aria-pressed={corAtiva === 'todas'} onClick={() => setCorAtiva('todas')}>
              Todas
            </button>
            {nomesCores.map((nome) => (
              <button
                type="button"
                key={nome}
                className={corAtiva === nome ? 'ativo' : ''}
                aria-pressed={corAtiva === nome}
                onClick={() => setCorAtiva(nome)}
              >
                <span aria-hidden="true" className="filtro-cor" style={{ backgroundColor: linhas.find((linha) => linha.cor_nome === nome)?.cor }} />
                {nome}
              </button>
            ))}
          </div>
        </div>

        <p className="resultado-linhas" role="status" aria-live="polite">
          {totalFiltrado === 1 ? '1 itinerário encontrado' : `${totalFiltrado} itinerários encontrados`}
        </p>

        {grupos.length ? (
          <div className="grupos-linhas">
            {grupos.map((grupo) => (
              <section key={grupo.nome} className="grupo-linha" aria-labelledby={`titulo-grupo-${grupo.nome}`}>
                <header className="grupo-linha-cabecalho" style={{ borderColor: grupo.cor }}>
                  <span className="grupo-linha-marcador" aria-hidden="true" style={{ backgroundColor: grupo.cor }} />
                  <div>
                    <h2 id={`titulo-grupo-${grupo.nome}`}>Linha {grupo.nome}</h2>
                    <p>{grupo.linhas.length} {grupo.linhas.length === 1 ? 'itinerário' : 'itinerários'} disponíveis</p>
                  </div>
                </header>
                <ul className="lista-itinerarios">
                  {grupo.linhas.map((linha) => (
                    <li key={linha.id}>
                      <Link className="cartao-itinerario" to={`/linha/${linha.id}`} style={{ borderLeftColor: linha.cor }}>
                        <div className="itinerario-identificacao">
                          <BadgeLinha numero={linha.numero} cor={linha.cor} corNome={linha.cor_nome} nome={linha.nome} />
                          <div className="itinerario-rota">
                            <strong>{trajetoCurto(linha.nome)}</strong>
                            <span>{linha.origem} <span aria-hidden="true">→</span> {linha.destino}</span>
                          </div>
                        </div>
                        <div className="itinerario-dados">
                          <span><MapPinned aria-hidden="true" size={16} /> {linha.pontos.length} {linha.pontos.length === 1 ? 'ponto' : 'pontos'}</span>
                          <span><Clock3 aria-hidden="true" size={16} /> A cada {linha.intervalo_min} min</span>
                          {linha.comprimento_m > 0 && <span>{distancia(linha.comprimento_m)} de percurso</span>}
                        </div>
                        <span className="itinerario-acao">Ver detalhes <ArrowRight aria-hidden="true" size={18} /></span>
                      </Link>
                    </li>
                  ))}
                </ul>
              </section>
            ))}
          </div>
        ) : (
          <div className="vazio linhas-sem-resultado">
            <h2>Nenhuma linha encontrada</h2>
            <p>Tente outro nome de bairro ou remova os filtros para ver todos os itinerários.</p>
            <button type="button" className="botao secundario" onClick={() => { setTermo(''); setCorAtiva('todas'); }}>
              Ver todas as linhas
            </button>
          </div>
        )}
      </section>
    </div>
  );
}
