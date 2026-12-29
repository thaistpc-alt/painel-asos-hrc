/* =========================================================
   LEITURA DA FONTE
========================================================= */

function lerFontePainel() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const aba = ss.getSheetByName(CONFIG.ABA_FONTE);

  if (!aba) {
    throw new Error("Aba FONTEpainel não encontrada.");
  }

  const ultimaLinha = aba.getLastRow();
  if (ultimaLinha < 2) return [];

  const totalLinhas = ultimaLinha - 1;

  /* V14.7:
     P:R possuem fórmulas pesadas sobre a AGENDA e não são mais necessárias
     para montar o contexto. O painel reconstrói essas informações diretamente
     da AGENDA. A leitura principal fica limitada a A:O e S é lida separadamente. */
  const dadosBase = aba
    .getRange(2, 1, totalLinhas, COL.DIAS_PARA_VENCER)
    .getValues();
  const marcacoesConvocacao = aba
    .getRange(2, COL.CONVOCACAO_BAIXADA, totalLinhas, 1)
    .getDisplayValues();

  const hojeISO = obterHojeISO();
  const saida = [];

  for (let idx = 0; idx < dadosBase.length; idx++) {
    const l = dadosBase[idx];
    if (!valorTexto(l[COL.MAT - 1])) continue;

    const periodicidade = periodicidadeFonteV15_(valorTexto(l[COL.FUNCAO - 1]));
    const dataPenultimoAso = formatarDataISO(l[COL.DATA_PENULTIMO_ASO - 1]);
    const dataUltimoAso = formatarDataISO(l[COL.DATA_ULTIMO_ASO - 1]);
    const proximoVencimento = adicionarMeses(dataUltimoAso, periodicidade);
    const dataConvocar = calcularDataConvocarV15_(dataUltimoAso, proximoVencimento, periodicidade);
    const dataLimite = calcularDataLimiteV15_(dataUltimoAso, proximoVencimento, periodicidade);
    const dataPrevistaIndicador = adicionarMeses(dataPenultimoAso, periodicidade);

    const diasParaVencer = calcularDiferencaDias(proximoVencimento, hojeISO);

    const situacao = valorTexto(l[COL.SITUACAO - 1]);

    saida.push({
      linha: idx + 2,

      mat: valorTexto(l[COL.MAT - 1]),
      matricula: valorTexto(l[COL.MAT - 1]),
      matriculaCompleta: valorTexto(l[COL.MATRICULA_COMPLETA - 1]),

      nome: valorTexto(l[COL.NOME - 1]),
      funcao: valorTexto(l[COL.FUNCAO - 1]),
      setor: valorTexto(l[COL.SETOR - 1]),

      situacao: situacao,
      situacaoNorm: normalizarTexto(situacao),

      tipoExame: valorTexto(l[COL.TIPO_EXAME - 1]),
      periodicidade: periodicidade,

      dataPenultimoAso: dataPenultimoAso,
      dataPenultimoAsoBR: formatarDataBR(dataPenultimoAso),

      dataUltimoAso: dataUltimoAso,
      dataUltimoAsoBR: formatarDataBR(dataUltimoAso),

      dataPrevistaIndicador: dataPrevistaIndicador,
      dataPrevistaIndicadorBR: formatarDataBR(dataPrevistaIndicador),

      proximoVencimento: proximoVencimento,
      proximoVencimentoBR: formatarDataBR(proximoVencimento),

      dataConvocar: dataConvocar,
      dataConvocarBR: formatarDataBR(dataConvocar),

      dataLimite: dataLimite,
      dataLimiteBR: formatarDataBR(dataLimite),

      diasParaVencer: diasParaVencer,
      prioridade: definirPrioridade(diasParaVencer),

      // Derivados da AGENDA em aplicarAsoRealizadoAgenda().
      dataAgendada: "",
      dataAgendadaBR: "",
      statusAgenda: "",
      statusAgendaNorm: "",
      informacoesAgenda: "",
      statusGeral: "",
      statusGeralNorm: "",

      convocacaoBaixada: valorTexto(
        marcacoesConvocacao[idx] && marcacoesConvocacao[idx][0]
      )
    });
  }

  marcarMatriculasAmbiguasPortal_(saida);
  return saida;
}

function marcarMatriculasAmbiguasPortal_(lista) {
  const contagem = new Map();
  (lista || []).forEach(c => {
    Array.from(new Set([c.matriculaCompleta, c.mat].map(x => String(x || "").trim()).filter(Boolean)))
      .forEach(k => contagem.set(k, (contagem.get(k) || 0) + 1));
  });
  (lista || []).forEach(c => {
    const chaves = [c.matriculaCompleta, c.mat].map(x => String(x || "").trim()).filter(Boolean);
    c.matriculaDuplicada = chaves.some(k => contagem.get(k) > 1);
    c.alertaCadastro = c.matriculaDuplicada ? "Matrícula duplicada na FONTEpainel; revisar situação antes de convocar." : "";
  });
}

/* =========================================================
   REGRAS DE NEGÓCIO
========================================================= */

function definirPrioridade(dias) {
  const n = Number(dias);

  if (dias === "" || dias === null || dias === undefined || isNaN(n)) return "Sem data";
  if (n < 0) return "Atrasado";
  if (n <= 30) return "Prioridade";
  return "No prazo";
}

function ehAtivo(c) {
  return c.situacaoNorm === "ATIVO";
}

function ehAsoRealizado(c) {
  return c.statusAgendaNorm.includes("ASO REALIZADO");
}

function ehNaoCompareceuAso(c) {
  return c.statusAgendaNorm === "NAO COMPARECEU ASO";
}

function ehReagendouAso(c) {
  const status = normalizarTexto(c && c.statusAgendaNorm || "");
  return status === "REAGENDOU" || status.includes("REAGENDOU");
}

function ehNaoCompareceuOuReagendou(c) {
  return ehNaoCompareceuAso(c) || ehReagendouAso(c);
}

function ehVencido(c) {
  return Number(c && c.diasParaVencer) < 0;
}

function ehAtrasadoAtivo(c) {
  return ehAtivo(c) && ehVencido(c);
}

function situacaoExcluidaIndicador(situacaoNorm) {
  const s = normalizarTexto(situacaoNorm);

  // Para indicadores, considerar apenas situações que representam colaborador elegível
  // ao acompanhamento periódico, como Ativo, Férias, Aviso etc.
  // Exclui afastamentos, desligamentos, licenças, aposentadorias e suspensões.
  const excluidas = [
    "DEMIT",
    "DESLIG",
    "RESCIS",
    "AFAST",
    "AF.PREVIDENCIA",
    "AF PREVIDENCIA",
    "AF.AC.TRABALHO",
    "AF AC TRABALHO",
    "INSS",
    "BENEFICIO",
    "LICENCA",
    "LICENÇA",
    "MATERN",
    "APOS",
    "INCAPACIDADE",
    "SUSPENS"
  ];

  return excluidas.some(e => s.includes(e));
}


/* =========================================================
   API PRINCIPAL DO PORTAL
========================================================= */

function obterDadosPortal(dataInicio, dataFim, forcarAtualizacao) {
  const chaveCache = "DADOS_V11_5_" + REVISAO_REGRA_CICLO_ASO + "_" + dataInicio + "_" + dataFim;
  const cacheado = forcarAtualizacao ? null : obterCachePortal(chaveCache);

  if (cacheado) {
    cacheado.meta = cacheado.meta || {};
    cacheado.meta.cache = "sim";
    cacheado.meta.geradoEm = cacheado.meta.geradoEm || Utilities.formatDate(new Date(), CONFIG.TIMEZONE, "dd/MM/yyyy HH:mm:ss");
    aplicarHistoricoEnviosPendencias(cacheado);
    return cacheado;
  }

  const lista = lerFontePainel();
  const eventosPorMatricula = montarEventosAgendaPorMatricula();

  aplicarOcorrenciasAgenda(lista, eventosPorMatricula);
  aplicarAsoRealizadoAgenda(lista, eventosPorMatricula);
  prepararFlagsPortal(lista);

  const convocarTodos = gerarListaConvocar(lista, dataInicio, dataFim)
    .filter(c => !c.asoRealizadoValido);
  const examesComplementares = gerarExamesComplementares(lista, dataInicio, dataFim)
    .filter(c => !c.asoRealizadoValido);

  const convocarPendentes = convocarTodos.filter(c => !ehAsoRealizado(c));
  const convocarRealizados = convocarTodos.filter(c => ehAsoRealizado(c));

  const agendadosPeriodo = lista
    .filter(c => noPeriodo(c.dataAgendada, dataInicio, dataFim) || (c.datasPeriodicosRealizados || []).some(d => noPeriodo(d,dataInicio,dataFim)))
    .sort(ordenarPorDataAgendada);

  const pendencias = gerarPendencias(lista, eventosPorMatricula);
  const faltosos = pendencias.operacionais;

  const prioridade = lista
    .filter(c => Number(c.diasParaVencer) <= 30 && Number(c.diasParaVencer) >= 0)
    .filter(c => !c.asoRealizadoAgendaAtual)
    .filter(c => !c.asoRealizadoValido)
    .sort((a, b) => Number(a.diasParaVencer) - Number(b.diasParaVencer));

  const vencidos = lista
    .filter(ehVencido)
    .filter(c => !c.asoRealizadoAgendaAtual)
    .filter(c => !c.asoRealizadoValido)
    .sort((a, b) => Number(a.diasParaVencer) - Number(b.diasParaVencer));

  const prioridadeAtivos = prioridade.filter(ehAtivo);
  const prioridadeOutros = prioridade.filter(c => !ehAtivo(c));

  const vencidosAtivos = vencidos.filter(ehAtivo);
  const vencidosOutros = vencidos.filter(c => !ehAtivo(c));

  const compareceramPeriodo = agendadosPeriodo.filter(c => (c.datasPeriodicosRealizados || []).some(d => noPeriodo(d,dataInicio,dataFim)));

  const resultado = {
    meta: {
      versao: "11.4",
      geradoEm: Utilities.formatDate(new Date(), CONFIG.TIMEZONE, "dd/MM/yyyy HH:mm:ss"),
      dataInicio: dataInicio,
      dataFim: dataFim,
      cache: "não",
      sincronizacaoAgenda: obterResumoSincronizacaoAgenda()
    },

    dashboard: {
      totalColaboradores: lista.length,
      totalConvocar: convocarTodos.length,
      totalConvocarPendentes: convocarPendentes.length,
      totalConvocarRealizados: convocarRealizados.length,
      totalAgendados: agendadosPeriodo.length,
      totalCompareceram: compareceramPeriodo.length,
      totalFaltosos: pendencias.operacionais.length,
      totalPrioridade: prioridade.length,
      totalVencidos: vencidos.length,
      totalVencidosAtivos: vencidosAtivos.length,
      totalAtrasadosAtivos: lista.filter(c => c.atrasadoAtivo && !c.asoRealizadoValido).length,
      totalExamesComplementares: examesComplementares.length
    },

    convocar: {
      todos: convocarTodos,
      pendentes: convocarPendentes,
      realizados: convocarRealizados
    },

    faltosos: faltosos,
    pendencias: pendencias,
    prioridadeAtivos: prioridadeAtivos,
    prioridadeOutros: prioridadeOutros,
    vencidosAtivos: vencidosAtivos,
    vencidosOutros: vencidosOutros,
    examesComplementares: examesComplementares,
    colaboradores: gerarColaboradoresPortal(lista),
    indicadores: gerarIndicadores(lista, dataInicio, dataFim)
  };

  salvarCachePortal(chaveCache, resultado);
  aplicarHistoricoEnviosPendencias(resultado);
  return resultado;
}

function prepararFlagsPortal(lista) {
  (lista || []).forEach(c => {
    c.ativoAtual = ehAtivo(c);
    c.asoRealizadoValido = temAsoRealizadoValido(c);
    // Apenas realização válida no ciclo atual exclui prioridade ou atraso.
    c.asoRealizadoAgendaAtual = c.asoRealizadoValido;
    c.vencidoAtual = ehVencido(c);
    c.atrasadoAtivo = c.ativoAtual && c.vencidoAtual;
  });
  return lista || [];
}

function ehEventoPeriodicoAgenda(evento) {
  const tipo = normalizarTexto(evento && (evento.tipoNorm || evento.tipo) || "");
  return tipo.includes("PERIODIC") || tipo.includes("PERIODICO");
}

function ehTipoAsoQualificaPendencia_(tipo) {
  const tipoNorm = normalizarTexto(tipo || "");
  return tipoNorm.includes("ADMISSIONAL") ||
    tipoNorm.includes("PERIODIC") || tipoNorm.includes("PERIODICO") ||
    tipoNorm.includes("RETORNO") ||
    (tipoNorm.includes("MUDANCA") && tipoNorm.includes("RISCO"));
}

function aplicarHistoricoEnviosPendencias(dadosPortal) {
  if (!dadosPortal) return dadosPortal;

  const listas = [
    dadosPortal.convocar && dadosPortal.convocar.todos || [],
    dadosPortal.convocar && dadosPortal.convocar.pendentes || [],
    dadosPortal.convocar && dadosPortal.convocar.realizados || [],
    dadosPortal.pendencias && dadosPortal.pendencias.necessitaReconvocacao || [],
    dadosPortal.pendencias && dadosPortal.pendencias.agendadosReagendados || [],
    dadosPortal.pendencias && dadosPortal.pendencias.operacionais || [],
    dadosPortal.pendencias && dadosPortal.pendencias.todos || [],
    dadosPortal.faltosos || []
  ];

  const itens = new Set(listas.flat());
  if (!itens.size) return dadosPortal;
  const matriculas = new Set();
  itens.forEach(item => {
    const mat = String(item.mat || "").trim();
    if (mat) matriculas.add(mat);
  });

  const historico = typeof obterResumoHistoricoEnviosConvocacao === "function"
    ? obterResumoHistoricoEnviosConvocacao(Array.from(matriculas))
    : {};

  itens.forEach(item => {
    const h = historico[String(item.mat || "").trim()] || {};
    const envio = String(h.ultimoEnvioEm || "");
    const novoCiclo = !!item.grupoConvocacao && !!item.dataBaseCiclo &&
      (!envio || envio.slice(0, 10) <= item.dataBaseCiclo);
    item.totalConvocacoesEnviadas = novoCiclo ? 0 : (Number(h.totalEnvios) || 0);
    item.ultimoEnvioConvocacao = novoCiclo ? "" : envio;
    item.destinatariosUltimaConvocacao = novoCiclo ? "" : (h.destinatarios || []).join(", ");
    item.temThreadConvocacao = !novoCiclo && !!h.threadId;
    if (novoCiclo) item.convocacaoBaixada = "";
  });

  return dadosPortal;
}

/** Consulta assistida baseada somente em registros do painel e da agenda. */
function consultarDiagnosticoASO(termo) {
  const consulta = normalizarTexto(String(termo || "").trim());
  if (consulta.length < 2) return { consulta: String(termo || ""), resultados: [], mensagem: "Digite pelo menos 2 caracteres." };
  const encontrados = lerFontePainel().filter(c =>
    normalizarTexto([c.nome, c.mat, c.matriculaCompleta, c.funcao, c.setor].join(" ")).includes(consulta)
  ).slice(0, 20);
  if (!encontrados.length) {
    return { consulta: String(termo || ""), resultados: [], mensagem: "Nenhum colaborador encontrado na FONTEpainel." };
  }

  const chaves = new Set(encontrados.flatMap(c => obterChavesMatricula(c.mat, c.matriculaCompleta)));
  const eventos = montarEventosAgendaPorMatricula(chaves);
  aplicarOcorrenciasAgenda(encontrados, eventos);
  aplicarAsoRealizadoAgenda(encontrados, eventos);
  prepararFlagsPortal(encontrados);
  const pendencias = gerarPendencias(encontrados, eventos).operacionais;
  const resultados = encontrados.map(c => {
    const p = pendencias.find(x => String(x.mat) === String(c.mat));
    const ev = obterEventosPorColaborador(eventos, c).map(e => ({
      data: e.data || "", dataBR: e.dataBR || formatarDataBR(e.data), tipo: e.tipo || "",
      status: e.status || "", realizado: !!e.ehAsoRealizado, linhaAgenda: e.linhaAgenda || ""
    }));
    const base = c.tipoExame || "sem tipo informado na base";
    const explicacao = c.matriculaDuplicada
      ? "Cadastro ambíguo: há matrícula duplicada na FONTEpainel. O registro está impedido de entrar em ações até revisão da fonte."
      : p
        ? "Pendente porque a AGENDA contém ocorrência periódica com status " + (p.statusPendencia || p.statusAgenda || "Não compareceu/Reagendou/Cancelado") + " em " + (p.dataUltimaPendenciaBR || "data não informada") + ", sem encerramento pela regra anual da pendência; Técnico em Radiologia precisa completar dois no ano."
        : c.asoDemissionalRealizado
          ? "Há ASO demissional realizado registrado; conforme a regra vigente, nenhuma pendência permanece."
          : c.asoRealizadoValido
            ? "A regra anual está satisfeita por: " + ((c.asosQualificaveisNoAno || []).map(e => (e.tipo || "ASO") + " em " + (e.dataBR || formatarDataBR(e.data))).join("; ") || "ASO qualificável no ano vigente") + ". Próximo vencimento calculado pela periodicidade da função."
            : "Não há pendência operacional aberta registrada. A data de vencimento é calculada pela data do último ASO mais " + c.periodicidade + " meses.";
    return {
      matricula: c.mat, nome: c.nome, funcao: c.funcao, situacao: c.situacao,
      linhaFonte: c.linha, matriculaDuplicada: !!c.matriculaDuplicada,
      ultimoAso: c.dataBaseCiclo || c.dataUltimoAso || "", tipoUltimoAso: base, periodicidade: c.periodicidade,
      vencimento: c.proximoVencimento || "", convocacao: c.dataConvocar || "",
      pendencia: p ? { data: p.dataUltimaPendencia || "", status: p.statusPendencia || p.statusAgenda || "", linhaAgenda: p.linhaAgenda || "" } : null,
      eventosAgenda: ev.slice(-12), explicacao: explicacao
    };
  });
  return { consulta: String(termo || ""), resultados: resultados, mensagem: resultados.length ? "" : "Nenhum colaborador encontrado na FONTEpainel." };
}

/**
 * Aplica em todos os colaboradores a quantidade de ocorrências de pendência
 * (Não compareceu ASO ou Reagendou) apurada pela aba AGENDA.
 * Essa propriedade é usada nas abas Pendências e Prioridade.
 */
function aplicarOcorrenciasAgenda(lista, eventosPorMatricula) {
  const mapaOcorrencias = eventosPorMatricula && eventosPorMatricula.__ocorrenciasPorMatricula
    ? eventosPorMatricula.__ocorrenciasPorMatricula
    : new Map();

  (lista || []).forEach(c => {
    const chaves = obterChavesMatricula(c.mat, c.matriculaCompleta);
    let total = 0;

    // O mesmo evento é indexado por variações da matrícula. Por isso usamos o maior
    // total encontrado entre as chaves, evitando soma duplicada e deixando a busca rápida.
    chaves.forEach(chave => {
      total = Math.max(total, Number(mapaOcorrencias.get(chave)) || 0);
    });

    // Fallback: quando o histórico da agenda não traz a pendência,
    // mas a FONTEpainel já informa o status atual como pendente.
    if (total === 0 && ehNaoCompareceuOuReagendou(c)) total = 1;

    c.qtdOcorrencias = total;
    c.ocorrencias = total;
    
  });

  return lista || [];
}
function aplicarAsoRealizadoAgenda(lista, eventosPorMatricula) {
  const hojeISO = obterHojeISO();

  (lista || []).forEach(c => {
    const eventos = obterEventosPorColaborador(eventosPorMatricula, c);
    const eventosComData = eventos.filter(e => e.data);
    const periodicos = eventosComData.filter(ehEventoPeriodicoAgenda);
    const ultimoPeriodico = periodicos.length
      ? periodicos[periodicos.length - 1]
      : null;

    c.dataUltimoEventoPeriodico = ultimoPeriodico ? (ultimoPeriodico.data || "") : "";
    c.dataUltimoEventoPeriodicoBR = formatarDataBR(c.dataUltimoEventoPeriodico);
    c.statusUltimoEventoPeriodico = ultimoPeriodico ? valorTexto(ultimoPeriodico.status) : "";
    c.statusUltimoEventoPeriodicoNorm = normalizarTexto(c.statusUltimoEventoPeriodico);

    /* DATA AGENDADA representa um agendamento utilizável pelo fluxo.
       Cancelado, não compareceu ou reagendou permanecem como histórico/pendência,
       mas não podem manter o colaborador como "Agendado no período". */
    const eventoOperacionalValido = ultimoPeriodico &&
      !ultimoPeriodico.ehCancelado &&
      !ultimoPeriodico.ehNaoCompareceu &&
      !ultimoPeriodico.ehReagendou
        ? ultimoPeriodico
        : null;

    c.dataAgendada = eventoOperacionalValido ? (eventoOperacionalValido.data || "") : "";
    c.dataAgendadaBR = formatarDataBR(c.dataAgendada);
    c.statusAgenda = ultimoPeriodico ? valorTexto(ultimoPeriodico.status) : "";
    c.statusAgendaNorm = normalizarTexto(c.statusAgenda);

    const realizadosTodos = eventosComData.filter(e => e.ehAsoRealizado);
    const realizadosPeriodicos = realizadosTodos.filter(ehEventoPeriodicoAgenda);
    const anoVigente = String(hojeISO || obterHojeISO()).slice(0, 4);
    const realizadosNoAno = realizadosTodos.filter(e =>
      String(e.data || "").slice(0, 4) === anoVigente &&
      ehTipoAsoQualificaPendencia_(e.tipoNorm || e.tipo)
    );
    const fonteTemAsoNoAno = String(c.dataUltimoAso || "").slice(0, 4) === anoVigente &&
      ehTipoAsoQualificaPendencia_(c.tipoExame || "") &&
      !realizadosNoAno.some(e => String(e.data || "") === String(c.dataUltimoAso || ""));
    const qualificaveisNoAno = realizadosNoAno.map(e => ({
      data: e.data || "",
      dataBR: e.dataBR || formatarDataBR(e.data),
      tipo: e.tipo || e.tipoNorm || "",
      origem: "AGENDA"
    }));
    if (fonteTemAsoNoAno) {
      qualificaveisNoAno.push({
        data: c.dataUltimoAso || "",
        dataBR: formatarDataBR(c.dataUltimoAso),
        tipo: c.tipoExame || "",
        origem: "FONTEpainel"
      });
    }
    const qualificaveisUnicos = new Map();
    qualificaveisNoAno.forEach(e => {
      const chave = String(e.data || "") + "|" + normalizarTexto(e.tipo || "");
      if (!qualificaveisUnicos.has(chave)) qualificaveisUnicos.set(chave, e);
    });
    c.asosQualificaveisNoAno = Array.from(qualificaveisUnicos.values());
    c.asosRealizadosNoAnoVigente = c.asosQualificaveisNoAno.length;
    c.asoDemissionalRealizado = realizadosTodos.some(e =>
      normalizarTexto(e.tipoNorm || e.tipo || "").includes("DEMISSIONAL")
    ) || (
      normalizarTexto(c.tipoExame || "").includes("DEMISSIONAL") &&
      !!c.dataUltimoAso
    );

    c.asosRealizadosNaoPeriodicos = realizadosTodos
      .filter(e => !ehEventoPeriodicoAgenda(e))
      .map(e => ({
        data: e.data || "",
        dataBR: e.dataBR || formatarDataBR(e.data),
        tipo: e.tipo || "",
        status: e.status || ""
      }));

    const ultimosPorTipo = {
      ADMISSIONAL: null,
      DEMISSIONAL: null,
      RETORNO: null,
      PERIODICO: null,
      MUDANCA_RISCO: null
    };

    realizadosTodos.forEach(e => {
      const tipo = normalizarTexto(e.tipoNorm || e.tipo || "");
      if (tipo.includes("ADMISSIONAL")) ultimosPorTipo.ADMISSIONAL = e;
      else if (tipo.includes("DEMISSIONAL")) ultimosPorTipo.DEMISSIONAL = e;
      else if (tipo.includes("RETORNO")) ultimosPorTipo.RETORNO = e;
      else if (tipo.includes("PERIODIC") || tipo.includes("PERIODICO")) ultimosPorTipo.PERIODICO = e;
      else if (tipo.includes("MUDANCA") && tipo.includes("RISCO")) ultimosPorTipo.MUDANCA_RISCO = e;
    });

    const informacoes = [];
    if (ultimosPorTipo.ADMISSIONAL) {
      informacoes.push(
        "ASO admissional realizado em " +
        (ultimosPorTipo.ADMISSIONAL.dataBR || formatarDataBR(ultimosPorTipo.ADMISSIONAL.data))
      );
    }
    if (ultimosPorTipo.MUDANCA_RISCO) {
      informacoes.push(
        "ASO de mudança de risco realizado em " +
        (ultimosPorTipo.MUDANCA_RISCO.dataBR || formatarDataBR(ultimosPorTipo.MUDANCA_RISCO.data))
      );
    }
    if (ultimosPorTipo.DEMISSIONAL) {
      informacoes.push(
        "ASO demissional realizado em " +
        (ultimosPorTipo.DEMISSIONAL.dataBR || formatarDataBR(ultimosPorTipo.DEMISSIONAL.data))
      );
    }
    if (ultimosPorTipo.RETORNO) {
      informacoes.push(
        "ASO de retorno realizado em " +
        (ultimosPorTipo.RETORNO.dataBR || formatarDataBR(ultimosPorTipo.RETORNO.data))
      );
    }
    if (ultimosPorTipo.PERIODICO) {
      informacoes.push(
        "ASO periódico realizado em " +
        (ultimosPorTipo.PERIODICO.dataBR || formatarDataBR(ultimosPorTipo.PERIODICO.data))
      );
    }

    if (ultimoPeriodico && !ultimoPeriodico.ehAsoRealizado && ultimoPeriodico.status) {
      informacoes.push(
        "Periódico " + String(ultimoPeriodico.status).toLowerCase() +
        (ultimoPeriodico.data ? " em " + (ultimoPeriodico.dataBR || formatarDataBR(ultimoPeriodico.data)) : "")
      );
    } else if (!informacoes.length && realizadosTodos.length) {
      const ultimoRealizado = realizadosTodos[realizadosTodos.length - 1];
      informacoes.push(
        "ASO realizado" +
        (ultimoRealizado.data
          ? " em " + (ultimoRealizado.dataBR || formatarDataBR(ultimoRealizado.data))
          : "")
      );
    }
    c.informacoesAgenda = informacoes.join("\n");

    if (realizadosPeriodicos.length === 0) {
      c.temAsoRealizadoAgenda = false;
      c.dataAsoRealizadoAgenda = "";
      c.dataAsoRealizadoAgendaBR = "";
      c.tipoAsoRealizadoAgenda = "";
    } else {
      const ultimoRealizado = realizadosPeriodicos[realizadosPeriodicos.length - 1];
      c.temAsoRealizadoAgenda = true;
      c.dataAsoRealizadoAgenda = ultimoRealizado.data;
      c.dataAsoRealizadoAgendaBR =
        ultimoRealizado.dataBR || formatarDataBR(ultimoRealizado.data);
      c.tipoAsoRealizadoAgenda = ultimoRealizado.tipo || "Periódico";
    }

    atualizarCicloOperacionalV16_(c, eventosComData, hojeISO);
    c.datasPeriodicosRealizados = Array.from(new Set(realizadosPeriodicos.filter(e => e.data <= hojeISO).map(e => e.data)));
    c.statusGeral = calcularStatusGeralPortalV14_7_(c, hojeISO);
    c.statusGeralNorm = normalizarTexto(c.statusGeral);
  });

  return lista || [];
}

function calcularStatusGeralPortalV14_7_(c, hojeISO) {
  const dataPeriodico = c && c.dataAgendada ? String(c.dataAgendada) : "";
  const vencimento = c && c.proximoVencimento ? String(c.proximoVencimento) : "";
  const statusPeriodico = normalizarTexto(c && c.statusAgenda ? c.statusAgenda : "");

  if (
    dataPeriodico &&
    vencimento &&
    (!c.dataBaseCiclo || dataPeriodico > c.dataBaseCiclo)
  ) {
    if (statusPeriodico.includes("ASO REALIZADO")) return "REALIZADO";
    return "AGENDADO";
  }

  if (vencimento && vencimento < hojeISO) return "VENCIDO";
  const diasParaVencimento = calcularDiferencaDias(vencimento, hojeISO);
  if (diasParaVencimento !== null && diasParaVencimento >= 0 && diasParaVencimento <= 30) return "PRIORIDADE";
  if (c && c.dataConvocar && c.dataConvocar <= hojeISO) return "CONVOCAR";
  return "EM DIA";
}

function atualizarCicloOperacionalV16_(c, eventos, hojeISO) {
  const baseFonte = String(c.dataUltimoAso || "");
  const realizados = (eventos || []).filter(e => e.ehAsoRealizado && e.data &&
    e.data <= hojeISO && ehTipoAsoQualificaPendencia_(e.tipoNorm || e.tipo));
  const datas = realizados.map(e => e.data).concat(baseFonte && baseFonte <= hojeISO ? [baseFonte] : []);
  const base = datas.sort().pop() || baseFonte;
  const periodicidade = Number(c.periodicidade) || periodicidadeFonteV15_(c.funcao);
  c.periodicidade = periodicidade;
  c.dataBaseCiclo = base;
  c.dataBase = base;
  c.dataUltimoAsoEfetiva = base;
  if (base) {
    c.proximoVencimento = adicionarMeses(base, periodicidade);
    c.proximoVencimentoBR = formatarDataBR(c.proximoVencimento);
    c.dataConvocar = calcularDataConvocarV15_(base, c.proximoVencimento, periodicidade);
    c.dataConvocarBR = formatarDataBR(c.dataConvocar);
    c.dataLimite = c.dataConvocar;
    c.dataLimiteBR = c.dataConvocarBR;
    c.diasParaVencer = calcularDiferencaDias(c.proximoVencimento, hojeISO);
    c.prioridade = definirPrioridade(c.diasParaVencer);
  }
  // AGENDA do ciclo anterior é histórico, não é o agendamento do próximo ciclo.
  const periodicos = (eventos || []).filter(e => ehEventoPeriodicoAgenda(e) && e.data &&
    (!base || e.data > base) &&
    (periodicidade === 6 || !base || e.data.slice(0,4) > base.slice(0,4)));
  const ultimo = periodicos[periodicos.length - 1];
  const utilizavel = ultimo && !ultimo.ehAsoRealizado && !ultimo.ehCancelado &&
    !ultimo.ehNaoCompareceu && !ultimo.ehReagendou;
  c.dataAgendada = utilizavel ? ultimo.data : "";
  c.dataAgendadaBR = formatarDataBR(c.dataAgendada);
  c.statusAgenda = ultimo ? valorTexto(ultimo.status) : "";
  c.statusAgendaNorm = normalizarTexto(c.statusAgenda);
}

function temAsoRealizadoValido(c) {
  if (!c) return false;
  const base = String(c.dataBaseCiclo || c.dataUltimoAso || "");
  const realizado = String(c.dataAsoRealizadoAgenda || "");
  if (!realizado || realizado > obterHojeISO() || (base && realizado <= base)) return false;
  // Um exame histórico não quita o próximo ciclo; semestral não é limitado ao ano civil.
  const periodicidade = Number(c.periodicidade) || periodicidadeFonteV15_(c.funcao);
  return periodicidade === 6 || !base || realizado.slice(0,4) > base.slice(0,4);
}

function dataMaiorQue(dataA, dataB) {
  if (!dataA || !dataB) return false;
  return String(dataA) > String(dataB);
}

function obterChavesMatricula(mat, matriculaCompleta) {
  const chaves = new Set();

  [mat, matriculaCompleta].forEach(valor => {
    const texto = String(valor || "").trim();
    if (!texto) return;

    chaves.add(texto);

    const digitos = somenteDigitos(texto);
    if (digitos) {
      chaves.add(digitos);
      chaves.add(String(Number(digitos))); // remove zeros à esquerda

      // Compatibilidade quando a agenda usa matrícula completa e a FONTE usa matrícula curta.
      if (digitos.length > 4) chaves.add(digitos.slice(-4));
      if (digitos.length > 5) chaves.add(digitos.slice(-5));
    }
  });

  return Array.from(chaves).filter(Boolean);
}

function obterEventosPorColaborador(eventosPorMatricula, colaborador) {
  const mapa = eventosPorMatricula || new Map();
  const chaves = obterChavesMatricula(colaborador.mat, colaborador.matriculaCompleta);
  const chaveCache = chaves.slice().sort().join("|");

  // A mesma consolidação era refeita em aplicarAsoRealizadoAgenda e gerarPendencias.
  // O cache existe somente durante a execução atual e não é serializado.
  if (!mapa.__eventosResolvidos) mapa.__eventosResolvidos = new Map();
  if (mapa.__eventosResolvidos.has(chaveCache)) {
    return mapa.__eventosResolvidos.get(chaveCache);
  }

  const vistos = new Set();
  const eventos = [];

  chaves.forEach(chave => {
    (mapa.get(chave) || []).forEach(e => {
      const idEvento = [e.mat || "", e.data || "", e.statusNorm || "", e.tipoNorm || ""].join("|");
      if (!vistos.has(idEvento)) {
        vistos.add(idEvento);
        eventos.push(e);
      }
    });
  });

  eventos.sort((a, b) => String(a.data || "").localeCompare(String(b.data || "")));
  mapa.__eventosResolvidos.set(chaveCache, eventos);
  return eventos;
}

function deveIgnorarPendenciaPorAsoNoAno_(colaborador, eventos, dataPendencia) {
  const anoVigente = String(dataPendencia || obterHojeISO()).slice(0, 4);
  const realizados = (eventos || []).filter(e => e && e.ehAsoRealizado && e.data && e.data <= obterHojeISO());
  const demissionalNaAgenda = realizados.some(e =>
    normalizarTexto(e.tipoNorm || e.tipo || "").includes("DEMISSIONAL")
  );
  const demissionalNaFonte = normalizarTexto(colaborador && colaborador.tipoExame || "")
    .includes("DEMISSIONAL") && !!(colaborador && colaborador.dataUltimoAso);
  if (demissionalNaAgenda || demissionalNaFonte) return true;

  const porAno = new Map();
  function adicionar(data) {
    if (!data || data > obterHojeISO() || data.slice(0,4) < anoVigente) return;
    const ano = data.slice(0,4);
    if (!porAno.has(ano)) porAno.set(ano, new Set());
    porAno.get(ano).add(data);
  }
  realizados.filter(e => ehTipoAsoQualificaPendencia_(e.tipoNorm || e.tipo)).forEach(e => adicionar(e.data));
  if (ehTipoAsoQualificaPendencia_(colaborador && colaborador.tipoExame || "")) adicionar(String(colaborador.dataUltimoAso || ""));
  const periodicidade = Number(colaborador && colaborador.periodicidade) ||
    periodicidadeFonteV15_(valorTexto(colaborador && colaborador.funcao || ""));
  const limiteAnual = periodicidade === 6 ? 2 : 1;
  return Array.from(porAno.values()).some(datas => datas.size >= limiteAnual);
}

function gerarPendencias(lista, eventosPorMatriculaParam) {
  const eventosPorMatricula = eventosPorMatriculaParam || montarEventosAgendaPorMatricula();
  const necessitaReconvocacao = [];
  const agendadosReagendados = [];
  const resolvidos = [];
  const processadas = new Set();

  (lista || []).forEach(colaborador => {
    if (colaborador.matriculaDuplicada) return;
    const mat = String(colaborador.mat || "").trim();
    if (!mat || processadas.has(mat)) return;
    processadas.add(mat);

    // A lista já vem consolidada, sem duplicidades e em ordem cronológica.
    const eventos = obterEventosPorColaborador(eventosPorMatricula, colaborador);
    const eventosPendencia = eventos.filter(e =>
      ehEventoPeriodicoAgenda(e) &&
      (e.ehNaoCompareceu || e.ehReagendou || e.ehCancelado) &&
      !deveIgnorarPendenciaPorAsoNoAno_(colaborador, eventos, e.data)
    );

    // Fallback: quando a aba AGENDA não possui histórico/status legível, usa o status atual da FONTEpainel.
    if (eventosPendencia.length === 0 && ehNaoCompareceuOuReagendou(colaborador) &&
        !deveIgnorarPendenciaPorAsoNoAno_(colaborador, eventos, colaborador.dataUltimoEventoPeriodico || colaborador.dataConvocar)) {
      eventosPendencia.push({
        mat: mat,
        data: colaborador.dataAgendada || colaborador.dataConvocar || "",
        dataBR: colaborador.dataAgendadaBR || colaborador.dataConvocarBR || "",
        status: colaborador.statusAgenda,
        statusNorm: colaborador.statusAgendaNorm,
        ehNaoCompareceu: ehNaoCompareceuAso(colaborador),
        ehReagendou: ehReagendouAso(colaborador)
      });
    }

    if (eventosPendencia.length === 0) return;

    const ultimaPendencia = eventosPendencia[eventosPendencia.length - 1];

    const itemBase = montarItemPendencia(colaborador, ultimaPendencia, eventosPendencia.length);

    let novaData = "";
    let novaDataBR = "";

    const proximoAgendamento = eventos.find(e =>
      e.data &&
      ehEventoPeriodicoAgenda(e) &&
      dataMaiorQue(e.data, ultimaPendencia.data) &&
      !e.ehNaoCompareceu &&
      !e.ehReagendou &&
      !e.ehCancelado &&
      !e.ehAsoRealizado
    );

    if (proximoAgendamento) {
      novaData = proximoAgendamento.data;
      novaDataBR = proximoAgendamento.dataBR || formatarDataBR(proximoAgendamento.data);
    } else if (colaborador.dataAgendada && dataMaiorQue(colaborador.dataAgendada, ultimaPendencia.data)) {
      novaData = colaborador.dataAgendada;
      novaDataBR = colaborador.dataAgendadaBR || formatarDataBR(colaborador.dataAgendada);
    }

    if (novaData) {
      agendadosReagendados.push(Object.assign({}, itemBase, {
        grupoPendencia: "Agendado/Reagendado",
        novaDataAgendada: novaData,
        novaDataAgendadaBR: novaDataBR || formatarDataBR(novaData),
        acaoPendencia: "Baixar nova convocação"
      }));
    } else {
      necessitaReconvocacao.push(Object.assign({}, itemBase, {
        grupoPendencia: "Necessita reconvocação",
        novaDataAgendada: "",
        novaDataAgendadaBR: "",
        acaoPendencia: "Gerar reconvocação"
      }));
    }
  });

  const ordenar = (a, b) => {
    const dataA = a.dataUltimaPendencia || "";
    const dataB = b.dataUltimaPendencia || "";
    if (dataA !== dataB) return dataB.localeCompare(dataA);
    return String(a.nome || "").localeCompare(String(b.nome || ""));
  };

  necessitaReconvocacao.sort(ordenar);
  agendadosReagendados.sort(ordenar);

  const operacionais = necessitaReconvocacao.concat(agendadosReagendados);

  return {
    necessitaReconvocacao: necessitaReconvocacao,
    agendadosReagendados: agendadosReagendados,
    operacionais: operacionais,
    todos: operacionais
  };
}
function montarItemPendencia(colaborador, evento, qtdOcorrencias) {
  let tipo = "Não compareceu";
  let observacao = "Status agenda: NÃO COMPARECEU ASO. Gerar reconvocação.";

  if (evento.ehReagendou) {
    tipo = "Reagendamento";
    observacao = "Status agenda: REAGENDOU. Gerar nova convocação com a nova data agendada exibida.";
  } else if (evento.ehCancelado) {
    tipo = "Cancelamento";
    observacao = "Periódico cancelado. Necessária nova programação enquanto o ciclo permanecer aberto.";
  }

  return Object.assign({}, colaborador, {
    dataUltimaPendencia: evento.data || "",
    dataUltimaPendenciaBR: evento.dataBR || formatarDataBR(evento.data),
    statusPendencia: evento.status || colaborador.statusAgenda || "",
    linhaAgenda: evento.linhaAgenda || "",
    tipoRegistroFaltoso: tipo,
    qtdOcorrencias: qtdOcorrencias || 1,
    ocorrencias: colaborador.qtdOcorrencias || colaborador.ocorrencias || (qtdOcorrencias || 1),
    observacaoFaltoso: observacao
  });
}

function montarEventosAgendaPorMatricula(chavesConsulta) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const aba = ss.getSheetByName(CONFIG.ABA_AGENDA);
  const mapaEventos = new Map();
  const mapaOcorrencias = new Map();

  // Propriedade auxiliar para cálculo rápido da coluna OCORR.
  mapaEventos.__ocorrenciasPorMatricula = mapaOcorrencias;

  if (!aba) return mapaEventos;

  const ultimaLinha = aba.getLastRow();
  const ultimaColuna = aba.getLastColumn();
  if (ultimaLinha < 2 || ultimaColuna < 1) return mapaEventos;

  const valores = aba.getRange(1, 1, ultimaLinha, ultimaColuna).getValues();
  const cfg = identificarColunasAgenda(valores);
  if (!cfg) return mapaEventos;

  for (let i = cfg.linhaDados; i < valores.length; i++) {
    const l = valores[i];
    const mat = String(l[cfg.colMatricula] || "").trim();
    if (!mat) continue;
    const chaves = obterChavesMatricula(mat, "");
    if (chavesConsulta && !chaves.some(chave => chavesConsulta.has(chave))) continue;

    const data = formatarDataISO(l[cfg.colData]);
    const status = valorTexto(l[cfg.colStatus]);
    const statusNorm = normalizarTexto(status);
    const linhaNorm = l.map(celula => normalizarTexto(celula)).join(" | ");
    if (!data && !statusNorm && !linhaNorm) continue;

    const tipo = cfg.colTipoExame >= 0 ? valorTexto(l[cfg.colTipoExame]) : "";
    const tipoNorm = normalizarTexto(tipo);

    const ehAsoRealizado = statusNorm.includes("ASO REALIZADO") || linhaNorm.includes("ASO REALIZADO");
    const ehNaoCompareceu =
      statusNorm === "NAO COMPARECEU ASO" ||
      statusNorm.includes("NAO COMPARECEU ASO") ||
      linhaNorm.includes("NAO COMPARECEU ASO");
    const ehReagendou =
      statusNorm === "REAGENDOU" ||
      statusNorm.includes("REAGENDOU") ||
      linhaNorm.includes("REAGENDOU");
      const ehCancelado =
  statusNorm.includes("CANCELADO") ||
  statusNorm.includes("CANCELADA") ||
  linhaNorm.includes("CANCELADO") ||
  linhaNorm.includes("CANCELADA");

    // Mantém o portal focado em ASO, mas não deixa de contar ocorrências quando
    // a coluna tipo está em branco ou mal preenchida e o próprio status já informa ASO.
    const tipoIndicaAso =
      tipoNorm.includes("PERIODICO") ||
      tipoNorm.includes("PERIÓDICO") ||
      tipoNorm.includes("ASO");

    const statusIndicaAso =
      statusNorm.includes("ASO") ||
      linhaNorm.includes("ASO") ||
      ehNaoCompareceu ||
      ehAsoRealizado;

    const ehRegistroAso = tipoIndicaAso || statusIndicaAso || !tipoNorm;
    if (!ehRegistroAso) continue;

    const evento = {
  mat: mat,
  data: data,
  dataBR: formatarDataBR(data),
  status: status,
  statusNorm: statusNorm,
  tipo: tipo,
  tipoNorm: tipoNorm,
  linhaAgenda: i + 1,
  ehAsoRealizado: ehAsoRealizado,
  ehNaoCompareceu: ehNaoCompareceu,
  ehReagendou: ehReagendou,
  ehCancelado: ehCancelado
};

    chaves.forEach(chave => {
      if (!mapaEventos.has(chave)) mapaEventos.set(chave, []);
      mapaEventos.get(chave).push(evento);
    });

    if ((tipoNorm.includes("PERIODIC") || tipoNorm.includes("PERIODICO")) && (ehNaoCompareceu || ehReagendou || ehCancelado)) {
      chaves.forEach(chave => {
        mapaOcorrencias.set(chave, (Number(mapaOcorrencias.get(chave)) || 0) + 1);
      });
    }
  }

  mapaEventos.forEach(eventos => {
    if (Array.isArray(eventos)) {
      eventos.sort((a, b) => String(a.data || "").localeCompare(String(b.data || "")));
    }
  });

  return mapaEventos;
}

function identificarColunasAgenda(valores) {
  const maxLinhasCabecalho = Math.min(8, valores.length);

  for (let i = 0; i < maxLinhasCabecalho; i++) {
    const cab = valores[i].map(normalizarTexto);
    const colMatricula = procurarColuna(cab, ["MATRICULA", "MAT", "CHAPA"]);
    const colStatus = procurarColuna(cab, ["STATUS", "SITUACAO", "SITUAÇÃO"]);
    const colData = procurarColuna(cab, ["DATA", "AGENDA", "AGENDADA"]);
    const colTipoExame = procurarColuna(cab, [
      "TIPO DO EXAME",
      "TIPO_DE_EXAME",
      "TIPO EXAME",
      "TIPO"
    ]);

    if (colMatricula >= 0 && colStatus >= 0 && colData >= 0) {
      return {
        linhaDados: i + 1,
        colMatricula: colMatricula,
        colStatus: colStatus,
        colData: colData,
        colTipoExame: colTipoExame
      };
    }
  }

  // Fallback compatível com a estrutura visual da aba AGENDA:
  // Data: coluna D, Tipo do exame/atendimento: coluna G, Matrícula: coluna H, Status: coluna M.
  return {
    linhaDados: 2,
    colData: 3,
    colTipoExame: 6,
    colMatricula: 7,
    colStatus: 12
  };
}

function procurarColuna(cabecalhoNormalizado, termos) {
  for (let i = 0; i < cabecalhoNormalizado.length; i++) {
    const nome = cabecalhoNormalizado[i] || "";
    if (termos.some(t => nome.includes(normalizarTexto(t)))) return i;
  }
  return -1;
}

function gerarListaNaoCompareceram(lista, dataInicio, dataFim) {
  // Mantida apenas para compatibilidade com versões anteriores.
  return gerarPendencias(lista).operacionais;
}

function obterResumoSincronizacaoAgenda() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const aba = ss.getSheetByName(CONFIG.ABA_AGENDA);

  if (!aba) {
    return "Aba " + CONFIG.ABA_AGENDA + " não encontrada.";
  }

  const ultimaSincronizacao = typeof obterUltimaSincronizacaoBaseV15_ === "function"
    ? obterUltimaSincronizacaoBaseV15_()
    : "";

  return "Base materializada | AGENDA: " + aba.getLastRow() +
    " linhas" +
    (ultimaSincronizacao ? " | Atualizada em " + ultimaSincronizacao : "");
}

function gerarListaConvocar(lista, dataInicio, dataFim) {
  return (lista || [])
    .filter(c => !c.matriculaDuplicada && situacaoPermiteBaixarConvocacao(c))
    .map(c => {
      let grupo = "";
      let dataReferencia = "";

      if (noPeriodo(c.dataAgendada, dataInicio, dataFim)) {
        grupo = "Agendado no período";
        dataReferencia = c.dataAgendada;
      }

      if (!grupo && !c.dataAgendada && noPeriodo(c.dataConvocar, dataInicio, dataFim)) {
        grupo = "Pendente de agendamento";
        dataReferencia = c.dataConvocar;
      }
      if (!grupo) return null;

      return Object.assign({}, c, {
        grupoConvocacao: grupo,
        dataReferenciaConvocacao: dataReferencia,
        dataReferenciaConvocacaoBR: formatarDataBR(dataReferencia)
      });
    })
    .filter(Boolean)
    .sort((a, b) => {
      const dataA = a.dataReferenciaConvocacao || a.dataConvocar || "";
      const dataB = b.dataReferenciaConvocacao || b.dataConvocar || "";

      if (dataA !== dataB) return dataA.localeCompare(dataB);

      return String(a.nome || "").localeCompare(String(b.nome || ""));
    });
}

function ordenarPorDataAgendada(a, b) {
  const dataA = a.dataAgendada || "";
  const dataB = b.dataAgendada || "";

  if (dataA !== dataB) return dataA.localeCompare(dataB);

  return String(a.nome || "").localeCompare(String(b.nome || ""));
}

function gerarExamesComplementares(lista, dataInicio, dataFim) {
  return gerarComplementaresDaConvocacao_(gerarListaConvocar(lista, dataInicio, dataFim));
}

function gerarComplementaresDaConvocacao_(convocar) {
  return convocar
    .filter(c => colaboradorExigeExameComplementar(c))
    .map(c => Object.assign({}, c, {
      grupoComplementar: obterGrupoExameComplementar(c),
      prioridadeComplementar: definirPrioridadeComplementar(c)
    }))
    .sort((a, b) => {
      const dataA = a.dataLimite || a.dataConvocar || "";
      const dataB = b.dataLimite || b.dataConvocar || "";
      if (dataA !== dataB) return dataA.localeCompare(dataB);
      return String(a.nome || "").localeCompare(String(b.nome || ""));
    });
}

function colaboradorExigeExameComplementar(c) {
  return !!obterGrupoExameComplementar(c);
}

function obterGrupoExameComplementar(c) {
  const setor = normalizarTexto(c && c.setor ? c.setor : "");
  const funcao = normalizarTexto(c && c.funcao ? c.funcao : "");

  if (setor.includes("MANUTENCAO")) return "Manutencao";
  if (setor.includes("CME") && funcao.includes("TECNICO") && funcao.includes("ENFERMAGEM")) return "Tecnico enfermagem - CME";
  if (setor.includes("NUTRICAO") && funcao.includes("COPEIR")) return "Copeiro - Nutricao";
  if (setor.includes("SESMT") && funcao.includes("TECNICO") && funcao.includes("SEGURANCA")) return "Tecnico seguranca - SESMT";
  if (setor.includes("SESMT") && funcao.includes("ENGENHEIRO") && funcao.includes("SEGURANCA")) return "Engenheiro seguranca - SESMT";
  if (funcao.includes("RADIOLOGIA") || funcao.includes("RAIOS X")) return "Radiologia";

  return "";
}

function definirPrioridadeComplementar(c) {
  const dias = Number(c && c.diasParaVencer);
  if (isNaN(dias)) return "Normal";
  if (dias < 0) return "Atrasado";
  if (dias <= 7) return "Agendar agora";
  if (dias <= 30) return "Prioritario";
  return "Programado";
}



/* =========================================================
   ABA COLABORADORES - V9.0
========================================================= */

function gerarColaboradoresPortal(lista) {
  const hojeISO = obterHojeISO();

  return (lista || [])
    .map(c => {
      /* A FONTEpainel pode manter por algum tempo a data do ASO anterior.
         Quando a AGENDA já possui um PERIÓDICO realizado posteriormente,
         esse evento passa a ser a referência efetiva da aba Geral. */
      const dataPeriodicoRealizado = c && c.temAsoRealizadoAgenda
        ? String(c.dataAsoRealizadoAgenda || "")
        : "";
      const usarAgendaComoUltimoAso =
        !!dataPeriodicoRealizado &&
        (!c.dataUltimoAso || dataMaiorQue(dataPeriodicoRealizado, c.dataUltimoAso));

      const dataUltimoAsoEfetiva = c.dataBaseCiclo || (usarAgendaComoUltimoAso
        ? dataPeriodicoRealizado
        : (c.dataUltimoAso || ""));

      const proximoVencimentoEfetivo = c.dataBaseCiclo ? c.proximoVencimento :
        usarAgendaComoUltimoAso && Number(c.periodicidade) > 0
          ? adicionarMeses(dataUltimoAsoEfetiva, Number(c.periodicidade))
          : (c.proximoVencimento || "");

      const colaboradorExibicao = Object.assign({}, c, {
        dataUltimoAsoEfetiva: dataUltimoAsoEfetiva,
        dataUltimoAsoBR: formatarDataBR(dataUltimoAsoEfetiva),
        proximoVencimentoEfetivo: proximoVencimentoEfetivo,
        proximoVencimentoBR: formatarDataBR(proximoVencimentoEfetivo),
        origemUltimoAso: usarAgendaComoUltimoAso ? "AGENDA" : "FONTE"
      });

      const dias = calcularDiferencaDias(proximoVencimentoEfetivo, hojeISO);
      const statusAso = definirStatusAsoColaborador(colaboradorExibicao, dias);

      return Object.assign({}, colaboradorExibicao, {
        statusAso: statusAso.texto,
        statusAsoClasse: statusAso.classe,
        diasStatusAso: dias === null ? "" : dias
      });
    })
    .sort((a, b) => String(a.nome || "").localeCompare(String(b.nome || "")));
}

function calcularDiasStatusColaborador(c, hojeISO) {
  if (!c || !c.proximoVencimento) return null;
  return calcularDiferencaDias(c.proximoVencimento, hojeISO);
}

function definirStatusAsoColaborador(c, dias) {
  const statusGeral = normalizarTexto(c && c.statusGeral ? c.statusGeral : "");

  if (statusGeral.includes("VENCIDO") || (dias !== null && Number(dias) < 0)) {
    return { texto: "Em atraso", classe: "vencido" };
  }

  if (dias !== null && Number(dias) <= 30) {
    return { texto: "Prioridade", classe: "media" };
  }

  return { texto: "Em dias", classe: "baixa" };
}

