"""Modo sob demanda (deploy serverless/Vercel): sem threads, a frota anda a cada requisição."""

import pytest

from movecidade import config
from movecidade.geo.tracado import CacheRotas
from movecidade.persistencia import Banco
from movecidade.repositorio import Repositorio
from movecidade.servicos import veiculos_no_mapa


@pytest.fixture
def sob_demanda(monkeypatch):
    monkeypatch.setattr(config, "SIMULADOR_ATIVO", True)
    monkeypatch.setattr(config, "SIMULADOR_SOB_DEMANDA", True)
    monkeypatch.setattr(config, "FALHA_GPS_ATIVA", False)


def _repo(caminho):
    r = Repositorio(Banco(caminho / "teste.db"), CacheRotas(caminho / "cache.json"), usar_osrm=False)
    r.carregar()
    return r


def _relogio(monkeypatch, instante):
    monkeypatch.setattr("movecidade.repositorio.time.time", lambda: instante[0])


def test_frota_aparece_e_anda_sem_threads(sob_demanda, monkeypatch, tmp_path):
    instante = [1_800_000_000.0 + 600.0]  # 10 min depois do início de uma hora
    _relogio(monkeypatch, instante)
    repo = _repo(tmp_path)
    repo.iniciar_frota()

    assert not any(sim.is_alive() for sim in repo._simuladores.values())
    assert veiculos_no_mapa(repo) == []  # nada publicado antes da primeira requisição

    repo.avancar_simulacao()
    antes = {v["id"]: (v["lat"], v["lon"]) for v in veiculos_no_mapa(repo)}
    assert len(antes) == len([v for v in repo.veiculos() if v.ativo])
    assert all(repo.ao_vivo(vid) for vid in antes)

    instante[0] += 20.0
    repo.avancar_simulacao()
    depois = {v["id"]: (v["lat"], v["lon"]) for v in veiculos_no_mapa(repo)}
    assert sum(antes[k] != depois[k] for k in antes) >= len(antes) // 2


def test_duas_instancias_mostram_a_mesma_posicao(sob_demanda, monkeypatch, tmp_path):
    instante = [1_800_000_000.0 + 1234.0]
    _relogio(monkeypatch, instante)
    posicoes = []
    for nome in ("a", "b"):
        (tmp_path / nome).mkdir()
        repo = _repo(tmp_path / nome)
        repo.iniciar_frota()
        repo.avancar_simulacao()
        posicoes.append({v["id"]: (v["lat"], v["lon"]) for v in veiculos_no_mapa(repo)})
    assert posicoes[0] == posicoes[1]
