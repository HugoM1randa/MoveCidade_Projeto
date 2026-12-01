"""Estado do ônibus em relação aos pontos (mapa ao vivo): parado, chegando, saindo ou em movimento."""

import pytest

from movecidade import config
from movecidade.servicos import estado_no_trajeto, veiculos_no_mapa

from .conftest import pacote


@pytest.mark.parametrize("s,parado,dist_prox,esperado", [
    (1000.0, True, 400.0, ("parado_no_ponto", "A")),
    (1050.0, False, 350.0, ("saindo", "A")),
    (1300.0, False, 100.0, ("chegando", "B")),
    (1200.0, False, 200.0, ("em_movimento", None)),
    (990.0, False, 410.0, ("chegando", "A")),   # 10 m antes de A, ainda não parou
])
def test_estado_no_trajeto(s, parado, dist_prox, esperado):
    assert estado_no_trajeto(s, parado, 1000.0, "A", dist_prox, "B") == esperado


def test_mapa_envia_estado_parado_no_ponto(repo):
    linha = repo.linha("azul-santa-rosa")
    progresso = linha.s_pontos[2] / linha.comprimento
    repo.ingerir(pacote(repo, "AZ-SR-1", progresso=progresso, is_at_stop=True, speed_kmh=0.0))
    v = next(x for x in veiculos_no_mapa(repo) if x["id"] == "AZ-SR-1")
    assert v["estado"] == "parado_no_ponto"
    assert v["estado_ponto_id"] == linha.pontos[2]
    assert v["estado_ponto"]


def test_mapa_sem_sinal_nao_tem_estado(repo, monkeypatch):
    repo.ingerir(pacote(repo, "AZ-SR-1", progresso=0.1))
    monkeypatch.setattr(config, "SEM_SINAL_APOS_S", -1.0)   # sinal "velho"
    v = next(x for x in veiculos_no_mapa(repo) if x["id"] == "AZ-SR-1")
    assert v["estado"] is None
