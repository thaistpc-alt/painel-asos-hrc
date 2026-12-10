/* Dashboard leve: não calcula indicadores anuais durante a abertura. */
function obterResumoPortalV13Leve(dataInicio, dataFim, forcarAtualizacao) {
  validarPeriodoV13_(dataInicio, dataFim);

  // Atualização forçada = sincronização real das fontes antes de reconstruir o cache.
  if (forcarAtualizacao && typeof sincronizarBaseV15_ === "function") {
    sincronizarBaseV15_(false, true);
  }
  if (forcarAtualizacao && typeof avancarRevisaoCacheV133_ === "function") {
    avancarRevisaoCacheV133_();
  }
  const chave = "RESUMO_LEVE_V3_" + dataInicio + "_" + dataFim;

  if (!forcarAtualizacao) {
    const cacheado = obterCacheV13_(chave);
    if (cacheado) {
      cacheado.meta = cacheado.meta || {};
      cacheado.meta.origemCache = cacheado.__origemCacheV13 || "cache";
      return cacheado;
    }
  }

  const contexto = construirContextoV13_(dataInicio, dataFim, !!forcarAtualizacao);
  const lista = contexto.lista || [];
  const pendencias = contexto.pendencias || { operacionais: [] };

  /* Preserva exatamente a regra vigente: colaboradores com NÃO COMPARECEU
     permanecem em Convocar e também aparecem em Pendências. */
  const convocar = gerarListaConvocar(lista, dataInicio, dataFim)
    .filter(c => !c.asoRealizadoValido);

  const complementares = gerarComplementaresDaConvocacao_(convocar);
  const pendentes = convocar.filter(c => !ehAsoRealizado(c));
  const realizados = convocar.filter(ehAsoRealizado);

  let totalAgendados = 0;
  let totalCompareceram = 0;
  let totalPrioridade = 0;
  let totalVencidos = 0;
  let totalVencidosAtivos = 0;
  let totalAtrasadosAtivos = 0;

  lista.forEach(c => {
    if (c.matriculaDuplicada) return;
    const compareceu = (c.datasPeriodicosRealizados || []).some(d => noPeriodo(d,dataInicio,dataFim));
    if (noPeriodo(c.dataAgendada, dataInicio, dataFim) || compareceu) totalAgendados++;
    if (compareceu) totalCompareceram++;
    if (!c.asoRealizadoAgendaAtual && !c.asoRealizadoValido) {
      const dias = Number(c.diasParaVencer);
      if (dias >= 0 && dias <= 30) totalPrioridade++;
      if (ehVencido(c)) {
        totalVencidos++;
        if (ehAtivo(c)) totalVencidosAtivos++;
      }
    }
    if (c.atrasadoAtivo && !c.asoRealizadoValido) totalAtrasadosAtivos++;
  });

  const resumo = {
    meta: {
      versao: "15.0",
      cache: contexto.origemCache === "nova" ? "não" : "sim",
      origemCache: contexto.origemCache || "nova",
      duracaoProcessamentoMs: contexto.duracaoProcessamentoMs || 0,
      geradoEm: Utilities.formatDate(new Date(), CONFIG.TIMEZONE, "dd/MM/yyyy HH:mm:ss"),
      dataInicio: dataInicio,
      dataFim: dataFim,
      ultimaSincronizacaoBase: typeof obterUltimaSincronizacaoBaseV15_ === "function"
        ? obterUltimaSincronizacaoBaseV15_()
        : ""
    },
    dashboard: {
      totalColaboradores: new Set(lista.map(c => String(c.mat || "").trim()).filter(Boolean)).size,
      totalCadastrosAmbiguos: lista.filter(c => c.matriculaDuplicada).length,
      totalConvocar: convocar.length,
      totalConvocarPendentes: pendentes.length,
      totalConvocarRealizados: realizados.length,
      totalAgendados: totalAgendados,
      totalCompareceram: totalCompareceram,
      totalFaltosos: (pendencias.operacionais || []).length,
      totalPrioridade: totalPrioridade,
      totalVencidos: totalVencidos,
      totalVencidosAtivos: totalVencidosAtivos,
      totalAtrasadosAtivos: totalAtrasadosAtivos,
      totalExamesComplementares: complementares.length
    }
  };

  salvarCacheV13_("MOD_CONVOCAR_" + dataInicio + "_" + dataFim, {
    convocar: { todos: convocar },
    __contextoV13: contexto.origemCache || "nova"
  });

  // A lista de complementares já foi calculada para o contador do Dashboard.
  // Reaproveita o resultado quando o usuário abrir a aba.
  salvarCacheV13_("MOD_COMPLEMENTARES_" + dataInicio + "_" + dataFim, {
    examesComplementares: complementares,
    __contextoV13: contexto.origemCache || "nova"
  });

  salvarCacheV13_(chave, resumo);
  return resumo;
}

function obterGraficoPortalV13(dataInicio, dataFim) {
  validarPeriodoV13_(dataInicio, dataFim);
  const chave = "GRAFICO_PERIODO_" + dataInicio + "_" + dataFim;
  const cacheado = obterCacheV13_(chave);
  if (cacheado) return cacheado;

  const contexto = construirContextoV13_(dataInicio, dataFim, false);
  const indicadores = obterIndicadoresPortalV14_6_(contexto, dataInicio, dataFim);
  const resultado = {
    ano: indicadores.ano,
    resumoMensal: filtrarMesesGraficoASO_(indicadores, dataFim),
    origemContexto: contexto.origemCache || "nova"
  };
  salvarCacheV13_(chave, resultado);
  return resultado;
}

function filtrarMesesGraficoASO_(indicadores, dataFim) {
  const mesAtual = Utilities.formatDate(new Date(), CONFIG.TIMEZONE, "yyyy-MM");
  return (indicadores.resumoMensal || []).filter(item => {
    const mes = String(item.mesAnalise || item.mes || "");
    return mes && (mes <= mesAtual || dataFim.slice(0, 4) > mesAtual.slice(0, 4));
  });
}

function carregarPainelASO(modulo, dataInicio, dataFim, sincronizar) {
  validarPeriodoV13_(dataInicio, dataFim);
  const sincronizacao = sincronizar ? sincronizarBaseV15_(true, false) : null;
  const resumo = obterResumoPortalV13Leve(dataInicio, dataFim, false);
  return {
    resumo: resumo,
    modulo: modulo ? obterModuloInterfaceASO(modulo, dataInicio, dataFim) : null,
    fontesIguais: !!(sincronizacao && sincronizacao.ignorado)
  };
}

function obterModuloInterfaceASO(modulo, dataInicio, dataFim) {
  const dados = montarModuloPortalV13_(modulo, dataInicio, dataFim, false);
  if (dados.convocar) {
    const camposAgenda = [
      "mat", "matricula", "matriculaCompleta", "nome", "funcao", "setor", "situacao",
      "grupoConvocacao", "dataConvocarBR", "proximoVencimentoBR", "dataAgendada", "dataAgendadaBR",
      "statusAgenda", "statusAgendaNorm", "informacoesAgenda", "ultimoEnvioConvocacao",
      "totalConvocacoesEnviadas", "convocacaoBaixada", "destinatariosUltimaConvocacao", "diasParaVencer"
    ];
    const todos = dados.convocar.todos.map(item => {
      const linha = { grupoComplementar: obterGrupoExameComplementar(item) };
      camposAgenda.forEach(campo => {
        if (item[campo] !== undefined) linha[campo] = item[campo];
      });
      return linha;
    });
    return { convocar: { todos: todos } };
  }
  if (dados.pendencias) {
    const p = dados.pendencias;
    return {
      pendencias: {
        necessitaReconvocacao: p.necessitaReconvocacao,
        agendadosReagendados: p.agendadosReagendados
      }
    };
  }
  if (dados.indicadores) {
    return {
      indicadores: dados.indicadores,
      mesesGrafico: filtrarMesesGraficoASO_(dados.indicadores, dataFim).map(i => i.mesAnalise || i.mes)
    };
  }
  return dados;
}
