/**
 * V15.0 - BASE MATERIALIZADA DO PAINEL DE ASOS
 *
 * Objetivo:
 * - eliminar IMPORTRANGE e ARRAYFORMULA do caminho operacional;
 * - sincronizar fontes externas em uma única rotina;
 * - materializar FONTEpainel e BASE_INDICADOR_ASO;
 * - preservar CONVOCAÇÃO ENVIADA por matrícula;
 * - permitir atualização manual e por gatilho.
 */

const BASE_V15 = {
  ORIGEM_AGENDA_ID: "1NJLlKL3foDBHHDPnWxz8Kypc0HU2izWoH6KvuZNy0lc",
  ORIGEM_AGENDA_ABA: "AGENDA",
  ORIGEM_FONTE_ABA: "FONTE",
  ORIGEM_GESTORES_ABA: "GESTORES",
  ORIGEM_ESCALA_ID: "1jWBi7VBF3KqcgJxxBjDEMD6y2WHfKpa2h6_7SZapHrM",
  ORIGEM_ESCALA_ABA: "Página1",
  ABA_CONFIG: "_CONFIG_ASOS",
  ABA_INDICADOR: "BASE_INDICADOR_ASO",
  COLUNAS_AGENDA: 20
};
const REVISAO_REGRA_CICLO_ASO = "V17";

function atualizarBaseCompletaV15() {
  return sincronizarBaseV15_(true, true);
}

function sincronizarBaseAutomaticamenteV15() {
  return sincronizarBaseV15_(true, false);
}

function sincronizarBaseV15_(invalidarCache, forcarAtualizacao) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) {
    throw new Error("Já existe uma atualização da base em andamento. Aguarde alguns instantes.");
  }

  const inicioTotal = Date.now();
  const etapas = [];
  let gravacaoIniciada = false;

  function medir(nome, fn) {
    const inicio = Date.now();
    const valor = fn();
    etapas.push({ etapa: nome, duracaoMs: Date.now() - inicio });
    return valor;
  }

  try {
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const config = lerConfigBaseV15_();
    const dadosFonte = medir("Ler FONTEpainel", function() {
      return lerDadosFontePainelV15_(ss);
    });
    const assinaturaFonte = assinarDadosFontePainelV15_(dadosFonte);

    const idAgenda = config.ORIGEM_AGENDA_ID || BASE_V15.ORIGEM_AGENDA_ID;
    const abaAgendaOrigem = config.ORIGEM_AGENDA_ABA || BASE_V15.ORIGEM_AGENDA_ABA;
    const idEscala = config.ORIGEM_ESCALA_ID || BASE_V15.ORIGEM_ESCALA_ID;
    const abaEscalaOrigem = config.ORIGEM_ESCALA_ABA || BASE_V15.ORIGEM_ESCALA_ABA;

    const modAgendaMs = DriveApp.getFileById(idAgenda).getLastUpdated().getTime();
    const modEscalaMs = DriveApp.getFileById(idEscala).getLastUpdated().getTime();
    const hoje = obterHojeISO();
    const ultimaData = String(config.ULTIMA_SINCRONIZACAO_ISO || "").substring(0, 10);
    const fontesIguais =
      String(config.ORIGEM_AGENDA_MODIFICADA_MS || "") === String(modAgendaMs) &&
      String(config.ORIGEM_ESCALA_MODIFICADA_MS || "") === String(modEscalaMs);

    if (!forcarAtualizacao && config.REVISAO_REGRA_CICLO === REVISAO_REGRA_CICLO_ASO && fontesIguais && ultimaData === hoje &&
        config.ASSINATURA_FONTEPAINEL === assinaturaFonte) {
      const resultadoIgnorado = {
        sucesso: true,
        ignorado: true,
        motivo: "Fontes sem alteração desde a última sincronização",
        atualizadoEm: config.ULTIMA_SINCRONIZACAO || "",
        duracaoTotalMs: Date.now() - inicioTotal,
        etapas: etapas
      };
      console.log(JSON.stringify(resultadoIgnorado, null, 2));
      return resultadoIgnorado;
    }

    const origemAgenda = medir("Abrir fonte agenda", function() {
      return SpreadsheetApp.openById(idAgenda);
    });

    const dadosAgenda = medir("Ler AGENDA origem", function() {
      const aba = origemAgenda.getSheetByName(abaAgendaOrigem);
      if (!aba) throw new Error("Aba de origem da AGENDA não encontrada: " + abaAgendaOrigem);
      const ultimaLinha = aba.getLastRow();
      if (ultimaLinha < 1) return [];
      return aba.getRange(1, 1, ultimaLinha, BASE_V15.COLUNAS_AGENDA).getValues();
    });

    const dadosGestores = medir("Ler GESTORES origem", function() {
      const aba = origemAgenda.getSheetByName(BASE_V15.ORIGEM_GESTORES_ABA);
      if (!aba) throw new Error("Aba de origem dos GESTORES não encontrada: " + BASE_V15.ORIGEM_GESTORES_ABA);
      const ultimaLinha = aba.getLastRow();
      if (ultimaLinha < 1) return [];
      const largura = Math.min(6, aba.getLastColumn());
      if (largura < 1) return [];
      return aba.getRange(1, 1, ultimaLinha, largura).getValues();
    });

    const dadosEscala = medir("Ler escala médica origem", function() {
      const origem = SpreadsheetApp.openById(idEscala);
      const aba = origem.getSheetByName(abaEscalaOrigem);
      if (!aba) throw new Error("Aba de origem da escala médica não encontrada: " + abaEscalaOrigem);
      const ultimaLinha = aba.getLastRow();
      if (ultimaLinha < 1) return [];
      const largura = Math.min(5, aba.getLastColumn());
      if (largura < 1) return [];
      return aba.getRange(1, 1, ultimaLinha, largura).getValues();
    });

    const enviadosPorMatricula = medir("Preservar histórico de convocação", function() {
      return mapearConvocacaoEnviadaV15_(ss);
    });

    // Valida e calcula tudo antes de modificar qualquer aba materializada.
    // Uma origem vazia por erro de seleção/permissão não pode apagar a base local.
    if (!dadosFonte.length) {
      throw new Error("FONTEpainel sem registros. Sincronização cancelada; os dados existentes foram preservados.");
    }
    if (!dadosAgenda.length) {
      throw new Error("A origem da AGENDA está vazia. Sincronização cancelada; os dados existentes foram preservados.");
    }
    const destinoAgenda = ss.getSheetByName(CONFIG.ABA_AGENDA);
    const destinoGestores = ss.getSheetByName("GESTORES");
    const destinoEscala = ss.getSheetByName("Escala médica");
    if (!destinoAgenda) throw new Error("Aba AGENDA não encontrada na base.");
    if (!destinoGestores) throw new Error("Aba GESTORES não encontrada na base.");
    if (!destinoEscala) throw new Error("Aba Escala médica não encontrada na base.");

    const eventos = medir("Indexar AGENDA em memória", function() {
      return montarEventosAgendaDeMatrizV15_(dadosAgenda);
    });

    const colaboradores = medir("Calcular FONTEpainel em memória", function() {
      return montarColaboradoresFonteV15_(dadosFonte, enviadosPorMatricula, eventos);
    });
    marcarMatriculasAmbiguasPortal_(colaboradores);

    gravacaoIniciada = true;
    medir("Materializar AGENDA", function() {
      escreverMatrizV15_(destinoAgenda, dadosAgenda, BASE_V15.COLUNAS_AGENDA);
    });

    medir("Materializar GESTORES", function() {
      escreverMatrizV15_(destinoGestores, dadosGestores, Math.max(1, dadosGestores[0]?.length || destinoGestores.getLastColumn() || 1));
      try { CacheService.getScriptCache().remove("GESTORES_V15"); } catch (e) { console.warn("Não foi possível invalidar o cache GESTORES_V15:", e); }
    });

    medir("Materializar escala médica", function() {
      escreverMatrizV15_(destinoEscala, dadosEscala, Math.max(1, dadosEscala[0]?.length || destinoEscala.getLastColumn() || 1));
    });

    medir("Gravar FONTEpainel", function() {
      gravarFontePainelV15_(ss, colaboradores);
    });

    medir("Gravar BASE_INDICADOR_ASO", function() {
      gravarBaseIndicadorV15_(ss, colaboradores);
    });

    const agoraDate = new Date();
    const agora = Utilities.formatDate(agoraDate, CONFIG.TIMEZONE, "dd/MM/yyyy HH:mm:ss");
    const agoraISO = Utilities.formatDate(agoraDate, CONFIG.TIMEZONE, "yyyy-MM-dd'T'HH:mm:ss");
    definirConfigsBaseV15EmLote_([
      ["REVISAO_REGRA_CICLO", REVISAO_REGRA_CICLO_ASO, "Regra de ciclos", "Apps Script"],
      ["ASSINATURA_FONTEPAINEL", assinarDadosFontePainelV15_(lerDadosFontePainelV15_(ss)), "Controle dos dados cadastrais da FONTEpainel", "Apps Script"],
      ["ORIGEM_DADOS_COLABORADORES", "FONTEpainel!B:O", "Cadastro e datas de ASO lidos exclusivamente da base do painel", "SESMT"],
      ["VERSAO_BASE", "15.0", "Estrutura materializada da base do Painel de ASOs", "Apps Script"],
      ["ULTIMA_SINCRONIZACAO", agora, "Última sincronização completa da base", "Apps Script"],
      ["ULTIMA_SINCRONIZACAO_ISO", agoraISO, "Controle técnico de atualização", "Apps Script"],
      ["FONTE_DERIVADA", "GERENCIADO_POR_SCRIPT", "A, J:R e T:U derivados por script; B:I e S preservados", "Apps Script"],
      ["AGENDA", "ESPELHO_POR_SCRIPT", "Sem IMPORTRANGE; origem AGENDA da planilha médica", "Apps Script"],
      ["GESTORES", "ESPELHO_POR_SCRIPT", "Sincronizado da planilha médica", "Apps Script"],
      ["ESCALA_MEDICA", "ESPELHO_POR_SCRIPT", "Sem IMPORTRANGE; sincronizada da planilha de escala", "Apps Script"],
      ["ORIGEM_ESCALA_ID", idEscala, "Planilha ESCALA MÉDICA SESMT", "Google Sheets"],
      ["ORIGEM_ESCALA_ABA", abaEscalaOrigem, "Aba usada no espelho da escala", "Google Sheets"],
      ["ORIGEM_AGENDA_MODIFICADA_MS", String(modAgendaMs), "Última modificação detectada na Agenda Médica", "Apps Script"],
      ["ORIGEM_ESCALA_MODIFICADA_MS", String(modEscalaMs), "Última modificação detectada na Escala Médica", "Apps Script"],
      ["LINHAS_AGENDA", String(dadosAgenda.length), "Quantidade de linhas materializadas", "Apps Script"],
      ["COLABORADORES_ATIVOS_BASE", String(colaboradores.length), "Registros materializados na FONTEpainel", "Apps Script"]
    ]);

    medir("Confirmar gravações", function() { SpreadsheetApp.flush(); });
    if (invalidarCache !== false && typeof avancarRevisaoCacheV133_ === "function") {
      avancarRevisaoCacheV133_();
    }

    const resultado = {
      sucesso: true,
      versaoBase: "15.0",
      atualizadoEm: agora,
      colaboradores: colaboradores.length,
      linhasAgenda: dadosAgenda.length,
      linhasGestores: dadosGestores.length,
      linhasEscala: dadosEscala.length,
      duracaoTotalMs: Date.now() - inicioTotal,
      etapas: etapas
    };

    console.log(JSON.stringify(resultado, null, 2));
    return resultado;
  } catch (erro) {
    if (gravacaoIniciada && typeof avancarRevisaoCacheV133_ === "function") avancarRevisaoCacheV133_();
    throw erro;
  } finally {
    lock.releaseLock();
  }
}

function escreverMatrizV15_(aba, matriz, largura) {
  if (!aba) return;
  const linhasNovas = matriz.length;
  const linhasAntigas = Math.max(aba.getLastRow(), 1);
  const colunas = Math.max(1, Number(largura) || 1);

  garantirDimensoesV15_(aba, Math.max(linhasNovas, 1), colunas);

  if (linhasNovas > 0) {
    aba.getRange(1, 1, linhasNovas, colunas).setValues(
      matriz.map(linha => {
        const copia = linha.slice(0, colunas);
        while (copia.length < colunas) copia.push("");
        return copia;
      })
    );
  }

  // Só limpa as linhas antigas excedentes depois que a nova matriz foi gravada.
  const linhasExcedentes = Math.max(0, linhasAntigas - linhasNovas);
  if (linhasExcedentes > 0) {
    aba.getRange(linhasNovas + 1, 1, linhasExcedentes, colunas).clearContent();
  }
}

function garantirDimensoesV15_(aba, linhas, colunas) {
  if (aba.getMaxRows() < linhas) {
    aba.insertRowsAfter(aba.getMaxRows(), linhas - aba.getMaxRows());
  }
  if (aba.getMaxColumns() < colunas) {
    aba.insertColumnsAfter(aba.getMaxColumns(), colunas - aba.getMaxColumns());
  }
}


/** Cadastro e datas da base local; a agenda não substitui estes campos. */
function lerDadosFontePainelV15_(ss) {
  const aba = ss.getSheetByName(CONFIG.ABA_FONTE);
  if (!aba) throw new Error("Aba FONTEpainel não encontrada.");
  if (aba.getLastRow() < 2) return [];
  const dados = aba.getRange(2, 2, aba.getLastRow() - 1, 14).getValues(); // B:O
  // Mantém todas as linhas da fonte para auditoria. A camada do painel marca
  // matrículas ambíguas e bloqueia ações até a inconsistência cadastral ser corrigida.
  return dados;
}

function assinarDadosFontePainelV15_(dados) {
  const linhas = (dados || []).slice().sort((a, b) =>
    valorTexto(a[0]).localeCompare(valorTexto(b[0])));
  return Utilities.base64Encode(Utilities.computeDigest(
    Utilities.DigestAlgorithm.SHA_256, JSON.stringify(linhas), Utilities.Charset.UTF_8
  ));
}

function mapearConvocacaoEnviadaV15_(ss) {
  const aba = ss.getSheetByName(CONFIG.ABA_FONTE);
  const mapa = new Map();
  if (!aba || aba.getLastRow() < 2) return mapa;

  const linhas = aba.getLastRow() - 1;
  const dados = aba.getRange(2, 2, linhas, 18).getValues(); // B:S
  dados.forEach(linha => {
    const matriculaCompleta = valorTexto(linha[0]);
    const enviada = valorTexto(linha[17]);
    if (matriculaCompleta && enviada) mapa.set(matriculaCompleta, enviada);
  });
  return mapa;
}

function montarEventosAgendaDeMatrizV15_(valores) {
  const mapaEventos = new Map();
  const mapaOcorrencias = new Map();
  mapaEventos.__ocorrenciasPorMatricula = mapaOcorrencias;

  if (!valores || !valores.length) return mapaEventos;

  const cfg = identificarColunasAgenda(valores.slice(0, Math.min(8, valores.length)));
  if (!cfg) return mapaEventos;

  for (let i = cfg.linhaDados; i < valores.length; i++) {
    const linha = valores[i] || [];
    const mat = String(linha[cfg.colMatricula] || "").trim();
    if (!mat) continue;

    const data = formatarDataISO(linha[cfg.colData]);
    const status = valorTexto(linha[cfg.colStatus]);
    const statusNorm = normalizarTexto(status);
    const tipo = cfg.colTipoExame >= 0 ? valorTexto(linha[cfg.colTipoExame]) : "";
    const tipoNorm = normalizarTexto(tipo);
    if (!data && !statusNorm && !tipoNorm) continue;

    const evento = {
      mat: mat,
      data: data,
      dataBR: formatarDataBR(data),
      status: status,
      statusNorm: statusNorm,
      tipo: tipo,
      tipoNorm: tipoNorm,
      ehAsoRealizado: statusNorm.includes("ASO REALIZADO"),
      ehNaoCompareceu: statusNorm.includes("NAO COMPARECEU ASO"),
      ehReagendou: statusNorm.includes("REAGENDOU"),
      ehCancelado: statusNorm.includes("CANCELAD")
    };

    const tipoIndicaAso = tipoNorm.includes("PERIODICO") || tipoNorm.includes("ASO");
    const statusIndicaAso = statusNorm.includes("ASO") || evento.ehNaoCompareceu || evento.ehAsoRealizado;
    if (!(tipoIndicaAso || statusIndicaAso || !tipoNorm)) continue;

    obterChavesMatricula(mat, "").forEach(chave => {
      if (!mapaEventos.has(chave)) mapaEventos.set(chave, []);
      mapaEventos.get(chave).push(evento);
      if ((tipoNorm.includes("PERIODIC") || tipoNorm.includes("PERIODICO")) && (evento.ehNaoCompareceu || evento.ehReagendou || evento.ehCancelado)) {
        mapaOcorrencias.set(chave, (Number(mapaOcorrencias.get(chave)) || 0) + 1);
      }
    });
  }

  return mapaEventos;
}

function deduplicarFonteV15_(linhas) {
  const mapa = new Map();
  const ordem = [];

  (linhas || []).forEach(linha => {
    const matricula = valorTexto(linha && linha[0]);
    if (!matricula) return;

    if (!mapa.has(matricula)) {
      mapa.set(matricula, linha);
      ordem.push(matricula);
      return;
    }

    const atual = mapa.get(matricula);
    const dataAtual = formatarDataISO(atual && atual[6]);
    const dataNova = formatarDataISO(linha && linha[6]);

    // Se houver divergência real entre duplicados, conserva o registro
    // com ASO mais recente; em empate mantém a primeira ocorrência.
    if (dataNova && (!dataAtual || dataNova > dataAtual)) {
      mapa.set(matricula, linha);
    }
  });

  return ordem.map(matricula => mapa.get(matricula));
}

function montarColaboradoresFonteV15_(dadosFonte, enviadosPorMatricula, eventos) {
  const hojeISO = obterHojeISO();
  const lista = [];

  (dadosFonte || []).forEach((linha, idx) => {
    const matriculaCompleta = valorTexto(linha[0]);
    if (!matriculaCompleta) return;

    const nome = valorTexto(linha[1]);
    const funcao = valorTexto(linha[2]);
    const setor = valorTexto(linha[3]);
    const situacao = valorTexto(linha[4]);
    const dataPenultimoAso = formatarDataISO(linha[5]);
    const dataUltimoAso = formatarDataISO(linha[6]);
    const tipoExame = valorTexto(linha[7]);

    const mat = reduzirMatriculaV15_(matriculaCompleta);
    const periodicidade = periodicidadeFonteV15_(funcao);
    // Datas derivadas exclusivamente da função e do último ASO, nunca de valores residuais J:O.
    const dataBase = dataUltimoAso;
    const proximoVencimento = adicionarMeses(dataBase, periodicidade);
    const dataConvocar = calcularDataConvocarV15_(dataBase, proximoVencimento, periodicidade);
    const dataLimite = calcularDataLimiteV15_(dataBase, proximoVencimento, periodicidade);
    const diasParaVencer = calcularDiferencaDias(proximoVencimento, hojeISO);

    lista.push({
      linha: idx + 2,
      mat: mat,
      matricula: mat,
      matriculaCompleta: matriculaCompleta,
      nome: nome,
      funcao: funcao,
      setor: setor,
      situacao: situacao,
      situacaoNorm: normalizarTexto(situacao),
      dataPenultimoAso: dataPenultimoAso,
      dataPenultimoAsoBR: formatarDataBR(dataPenultimoAso),
      dataUltimoAso: dataUltimoAso,
      dataUltimoAsoBR: formatarDataBR(dataUltimoAso),
      tipoExame: tipoExame,
      periodicidade: periodicidade,
      dataBase: dataBase,
      proximoVencimento: proximoVencimento,
      proximoVencimentoBR: formatarDataBR(proximoVencimento),
      dataConvocar: dataConvocar,
      dataConvocarBR: formatarDataBR(dataConvocar),
      dataLimite: dataLimite,
      dataLimiteBR: formatarDataBR(dataLimite),
      diasParaVencer: diasParaVencer === null ? "" : diasParaVencer,
      prioridade: definirPrioridade(diasParaVencer),
      dataAgendada: "",
      dataAgendadaBR: "",
      statusAgenda: "",
      statusAgendaNorm: "",
      informacoesAgenda: "",
      statusGeral: "",
      statusGeralNorm: "",
      convocacaoBaixada: enviadosPorMatricula.get(matriculaCompleta) || ""
    });
  });

  aplicarOcorrenciasAgenda(lista, eventos);
  aplicarAsoRealizadoAgenda(lista, eventos);
  prepararFlagsPortal(lista);

  return lista;
}

function reduzirMatriculaV15_(matriculaCompleta) {
  const texto = valorTexto(matriculaCompleta);
  const numero = Number(texto);
  if (!isNaN(numero) && numero >= 2000000) return String(numero - 2000000);
  return texto;
}

function periodicidadeFonteV15_(funcao) {
  const f = normalizarTexto(funcao);
  // Regra do painel: técnicos(as) em Radiologia = 6 meses; demais funções = 12 meses.
  // Aceita grafias do cadastro como TECNICO EM RADIOLOGIA, TECNICO(A) EM RADIOLOGIA.
  const tecnico = /\bTECNIC(?:O|A)(?:\(A\))?\b/.test(f) || f.includes("TECNICO(A)");
  const radiologia = f.includes("RADIOLOGIA") || f.includes("RAIOS X");
  return tecnico && radiologia ? 6 : 12;
}

function calcularDataConvocarV15_(ultimoAso, vencimento, periodicidade) {
  if (!vencimento) return "";
  if (Number(periodicidade) === 6) return adicionarDiasV15_(vencimento, -15);
  const candidata = adicionarMeses(ultimoAso, 10);
  if (!candidata) return "";
  // Vencimentos em janeiro e fevereiro entram na fila de janeiro do ano do vencimento.
  if (["01", "02"].includes(vencimento.substring(5, 7))) {
    return vencimento.substring(0, 4) + "-01-01";
  }
  // Não antecipa um novo periódico para o mesmo ano do último ASO.
  const primeiroDiaAnoSeguinte = (Number(ultimoAso.slice(0,4)) + 1) + "-01-01";
  return candidata < primeiroDiaAnoSeguinte ? primeiroDiaAnoSeguinte : candidata;
}

function calcularDataLimiteV15_(ultimoAso, vencimento, periodicidade) {
  // Compatibilidade com a coluna legada: não existe uma segunda regra de prazo.
  return calcularDataConvocarV15_(ultimoAso, vencimento, periodicidade);
}

function adicionarDiasV15_(dataISO, dias) {
  const texto = formatarDataISO(dataISO);
  if (!texto) return "";

  const data = new Date(Date.UTC(
    Number(texto.substring(0, 4)),
    Number(texto.substring(5, 7)) - 1,
    Number(texto.substring(8, 10))
  ));
  data.setUTCDate(data.getUTCDate() + Number(dias || 0));

  return [
    data.getUTCFullYear(),
    String(data.getUTCMonth() + 1).padStart(2, "0"),
    String(data.getUTCDate()).padStart(2, "0")
  ].join("-");
}

function gravarFontePainelV15_(ss, lista) {
  const aba = ss.getSheetByName(CONFIG.ABA_FONTE);
  if (!aba) throw new Error("Aba FONTEpainel não encontrada.");
  const total = aba.getLastRow() - 1;
  if (total < 1) return;
  const mats = Array.from({length: total}, () => [""]);
  const agenda = Array.from({length: total}, () => ["", "", ""]);
  const ciclo = Array.from({length: total}, () => ["", "", "", "", "", ""]);
  const periodo = Array.from({length: total}, () => ["", ""]);
  (lista || []).forEach(c => {
    const idx = c.linha - 2;
    if (idx < 0 || idx >= total) throw new Error("Linha inválida da FONTEpainel.");
    mats[idx] = [numeroOuTextoV15_(c.mat)];
    ciclo[idx] = [
      Number(c.periodicidade) || "",
      dateOuVazioV15_(c.dataBase),
      dateOuVazioV15_(c.proximoVencimento),
      dateOuVazioV15_(c.dataConvocar),
      dateOuVazioV15_(c.dataLimite),
      c.diasParaVencer === "" ? "" : Number(c.diasParaVencer)
    ];
    agenda[idx] = [dateOuVazioV15_(c.dataAgendada), c.informacoesAgenda || "", c.statusGeral || ""];
    periodo[idx] = [
      c.dataConvocar ? Number(c.dataConvocar.substring(5, 7)) : "",
      c.dataUltimoAso ? Number(c.dataUltimoAso.substring(0, 4)) : ""
    ];
  });
  // Cadastro B:I e histórico S preservados. J:O são derivados do último ASO e da função.
  aba.getRange(2, 1, total, 1).setValues(mats);
  aba.getRange(2, 10, total, 6).setValues(ciclo);
  aba.getRange(2, 11, total, 4).setNumberFormat("dd/MM/yyyy");
  aba.getRange(2, 16, total, 3).setValues(agenda);
  aba.getRange(2, 20, total, 2).setValues(periodo);
  aba.getRange(2, 16, total, 1).setNumberFormat("dd/MM/yyyy");
}

function dateOuVazioV15_(iso) {
  const texto = formatarDataISO(iso);
  if (!texto) return "";
  return new Date(
    Number(texto.substring(0, 4)),
    Number(texto.substring(5, 7)) - 1,
    Number(texto.substring(8, 10))
  );
}

function numeroOuTextoV15_(valor) {
  const texto = valorTexto(valor);
  if (!texto) return "";
  const numero = Number(texto);
  return isNaN(numero) ? texto : numero;
}

function colunaNumeroV15_(letra) {
  let n = 0;
  String(letra || "").toUpperCase().split("").forEach(c => {
    n = n * 26 + c.charCodeAt(0) - 64;
  });
  return n;
}

function gravarBaseIndicadorV15_(ss, lista) {
  let aba = ss.getSheetByName(BASE_V15.ABA_INDICADOR);
  if (!aba) aba = ss.insertSheet(BASE_V15.ABA_INDICADOR);

  const cabecalho = [
    "MAT", "NOME", "FUNCAO", "SITUACAO", "TIPO_DO_EXAME", "CICLO",
    "VENCIMENTO_ANALISADO", "DATA_REALIZACAO", "STATUS_AGENDA",
    "DIAS_ANTECEDENCIA", "CLASSIFICACAO"
  ];

  const linhas = [];
  (lista || []).forEach(c => {
    if (c.matriculaDuplicada) return;
    if (!ehAtivoIndicadorASO(c) || !ehTipoPeriodicoIndicadorASO(c) || !c.periodicidade) return;

    obterEventosIndicadorASO(c).forEach(evento => {
      const classificacao = classificarEventoIndicadorASO(evento);
      linhas.push([
        numeroOuTextoV15_(c.mat),
        c.nome || "",
        c.funcao || "",
        c.situacao || "",
        c.tipoExame || "",
        evento.origem || "",
        dateOuVazioV15_(evento.dataPrevista),
        dateOuVazioV15_(evento.dataRealizada),
        c.informacoesAgenda || c.statusAgenda || "",
        evento.antecedencia === null ? "" : Number(evento.antecedencia),
        classificacao
      ]);
    });
  });

  garantirDimensoesV15_(aba, linhas.length + 1, cabecalho.length);
  const ultimaLinhaAnterior = Math.max(aba.getLastRow(), 1);
  aba.getRange(1, 1, 1, cabecalho.length).setValues([cabecalho]);
  if (linhas.length) {
    aba.getRange(2, 1, linhas.length, cabecalho.length).setValues(linhas);
    aba.getRange(2, 7, linhas.length, 2).setNumberFormat("dd/MM/yyyy");
    aba.getRange(2, 10, linhas.length, 1).setNumberFormat("0");
  }
  const primeiraLinhaExcedente = linhas.length + 2;
  if (ultimaLinhaAnterior >= primeiraLinhaExcedente) {
    aba.getRange(primeiraLinhaExcedente, 1, ultimaLinhaAnterior - linhas.length - 1, cabecalho.length).clearContent();
  }

  if (!aba.isSheetHidden()) aba.hideSheet();
}

function lerConfigBaseV15_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const aba = ss.getSheetByName(BASE_V15.ABA_CONFIG);
  const obj = {};
  if (!aba || aba.getLastRow() < 2) return obj;

  aba.getRange(2, 1, aba.getLastRow() - 1, 2).getDisplayValues().forEach(linha => {
    const chave = String(linha[0] || "").trim();
    if (chave) obj[chave] = String(linha[1] || "").trim();
  });
  return obj;
}

function definirConfigsBaseV15EmLote_(registros) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let aba = ss.getSheetByName(BASE_V15.ABA_CONFIG);

  if (!aba) {
    aba = ss.insertSheet(BASE_V15.ABA_CONFIG);
    aba.getRange(1, 1, 1, 4).setValues([["CHAVE", "VALOR", "DESCRIÇÃO", "RESPONSÁVEL"]]);
  }

  const existentes = aba.getLastRow() >= 2
    ? aba.getRange(2, 1, aba.getLastRow() - 1, 4).getDisplayValues()
    : [];
  const mapa = new Map();

  existentes.forEach(linha => {
    const chave = String(linha[0] || "").trim();
    if (chave) mapa.set(chave, linha);
  });

  (registros || []).forEach(registro => {
    const chave = String(registro[0] || "").trim();
    if (!chave) return;
    mapa.set(chave, [
      chave,
      registro[1] === null || registro[1] === undefined ? "" : String(registro[1]),
      String(registro[2] || ""),
      String(registro[3] || "")
    ]);
  });

  const linhas = Array.from(mapa.values());
  const ultimaLinhaAnterior = Math.max(aba.getLastRow(), 1);
  if (linhas.length) aba.getRange(2, 1, linhas.length, 4).setValues(linhas);
  const primeiraLinhaExcedente = linhas.length + 2;
  if (ultimaLinhaAnterior >= primeiraLinhaExcedente) {
    aba.getRange(primeiraLinhaExcedente, 1, ultimaLinhaAnterior - linhas.length - 1, 4).clearContent();
  }
  if (!aba.isSheetHidden()) aba.hideSheet();
}

function definirConfigBaseV15_(chave, valor, descricao, responsavel) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let aba = ss.getSheetByName(BASE_V15.ABA_CONFIG);

  if (!aba) {
    aba = ss.insertSheet(BASE_V15.ABA_CONFIG);
    aba.getRange(1, 1, 1, 4).setValues([["CHAVE", "VALOR", "DESCRIÇÃO", "RESPONSÁVEL"]]);
    aba.hideSheet();
  }

  const ultimaLinha = aba.getLastRow();
  const chaves = ultimaLinha >= 2
    ? aba.getRange(2, 1, ultimaLinha - 1, 1).getDisplayValues().flat()
    : [];
  const indice = chaves.findIndex(item => String(item || "").trim() === String(chave));
  const linha = indice >= 0 ? indice + 2 : ultimaLinha + 1;

  aba.getRange(linha, 1, 1, 4).setValues([[
    String(chave || ""),
    valor === null || valor === undefined ? "" : String(valor),
    String(descricao || ""),
    String(responsavel || "")
  ]]);

  if (!aba.isSheetHidden()) aba.hideSheet();
}

function obterUltimaSincronizacaoBaseV15_() {
  const cfg = lerConfigBaseV15_();
  return cfg.ULTIMA_SINCRONIZACAO || "";
}


function obterGestoresV15() {
  const chave = "GESTORES_V15";
  const cache = CacheService.getScriptCache();

  try {
    const salvo = cache.get(chave);
    if (salvo) return JSON.parse(salvo);
  } catch (e) {
    console.warn("Cache GESTORES_V15 inválido; os dados serão relidos da planilha:", e);
  }

  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const aba = ss.getSheetByName("GESTORES");
  if (!aba || aba.getLastRow() < 2) return [];

  const dados = aba.getRange(2, 1, aba.getLastRow() - 1, Math.min(5, aba.getLastColumn()))
    .getDisplayValues();

  const gestores = dados
    .map(linha => ({
      nome: String(linha[0] || "").trim(),
      setor: String(linha[1] || "").trim(),
      email: String(linha[2] || "").trim(),
      telefone: String(linha[3] || "").trim(),
      observacao: String(linha[4] || "").trim()
    }))
    .filter(item => item.email && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(item.email))
    .sort((a, b) => String(a.nome || "").localeCompare(String(b.nome || "")));

  try {
    cache.put(chave, JSON.stringify(gestores), 1800);
  } catch (e) {
    console.warn("Não foi possível armazenar o cache GESTORES_V15; a consulta seguirá sem cache:", e);
  }

  return gestores;
}

function instalarAtualizacaoAutomaticaV15() {
  const nome = "sincronizarBaseAutomaticamenteV15";
  ScriptApp.getProjectTriggers()
    .filter(t => t.getHandlerFunction() === nome)
    .forEach(t => ScriptApp.deleteTrigger(t));

  ScriptApp.newTrigger(nome)
    .timeBased()
    .everyMinutes(5)
    .create();

  return {
    sucesso: true,
    mensagem: "Atualização automática configurada para cada 5 minutos."
  };
}

function removerAtualizacaoAutomaticaV15() {
  const nomes = new Set(["sincronizarBaseAutomaticamenteV15", "atualizarBaseCompletaV15"]);
  let removidos = 0;

  ScriptApp.getProjectTriggers()
    .filter(t => nomes.has(t.getHandlerFunction()))
    .forEach(t => {
      ScriptApp.deleteTrigger(t);
      removidos++;
    });

  return { sucesso: true, removidos: removidos };
}
