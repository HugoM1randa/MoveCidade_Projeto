import { BusFront, History, House, Map as MapIcon, Settings, WifiOff } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, Outlet, useLocation } from 'react-router-dom';
import { BannerViagem } from './BannerViagem';

function useOnline() {
  const [online, setOnline] = useState(navigator.onLine);
  useEffect(() => {
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    return () => {
      window.removeEventListener('online', on);
      window.removeEventListener('offline', off);
    };
  }, []);
  return online;
}

const ITENS = [
  { para: '/', rotulo: 'Início', Icone: House },
  { para: '/linhas', rotulo: 'Linhas', Icone: BusFront },
  { para: '/mapa', rotulo: 'Mapa', Icone: MapIcon },
  { para: '/historico', rotulo: 'Histórico', Icone: History },
  { para: '/acessibilidade', rotulo: 'Ajustes', Icone: Settings },
];

/** Celular: quem rola é o <main>. Rolando para baixo o topo (só a logo) some; para cima, volta. */
function useTopoOculto(pathname: string) {
  const [oculto, setOculto] = useState(false);
  useEffect(() => {
    const main = document.getElementById('conteudo');
    if (!main) return;
    let ultimo = main.scrollTop;
    const aoRolar = () => {
      const y = main.scrollTop;
      if (Math.abs(y - ultimo) < 8) return; // ignora tremidas do dedo
      setOculto(y > 72 && y > ultimo);
      ultimo = y;
    };
    main.addEventListener('scroll', aoRolar, { passive: true });
    return () => main.removeEventListener('scroll', aoRolar);
  }, []);
  useEffect(() => setOculto(false), [pathname]);
  return oculto;
}

export function LayoutPassageiro() {
  const online = useOnline();
  const local = useLocation();
  const topoOculto = useTopoOculto(local.pathname);
  return (
    <div className="app-passageiro">
      <a className="pular" href="#conteudo">Pular para o conteúdo</a>
      <header className={`topo${topoOculto ? ' oculto' : ''}`}>
        <Link to="/" className="marca" aria-label="MoveCidade, início">
          <img className="logo" src="/logotipo.jpeg" alt="" width={168} height={64} />
        </Link>
        <nav aria-label="Principal" className="nav-principal">
          <ul>
            {ITENS.map(({ para, rotulo, Icone }) => {
              const ativo = local.pathname === para || (para === '/linhas' && local.pathname.startsWith('/linha/'));
              return (
                <li key={para}>
                  <Link to={para} className={ativo ? 'active' : undefined} aria-current={ativo ? 'page' : undefined}>
                    <Icone aria-hidden="true" size={22} />
                    <span>{rotulo}</span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </nav>
      </header>
      {!online && (
        <p className="faixa-offline" role="status">
          <WifiOff aria-hidden="true" size={18} /> Sem conexão — mostrando últimos dados.
        </p>
      )}
      <BannerViagem />
      <main id="conteudo" tabIndex={-1}>
        <Outlet />
      </main>
    </div>
  );
}
