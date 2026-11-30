import { Accessibility, BusFront, History, House, Map as MapIcon, WifiOff } from 'lucide-react';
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
  { para: '/acessibilidade', rotulo: 'Acessibilidade', Icone: Accessibility },
];

export function LayoutPassageiro() {
  const online = useOnline();
  const local = useLocation();
  return (
    <div className="app-passageiro">
      <a className="pular" href="#conteudo">Pular para o conteúdo</a>
      <header className="topo">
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
