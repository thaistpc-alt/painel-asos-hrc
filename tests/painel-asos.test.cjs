const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const zlib = require('node:zlib');
const crypto = require('node:crypto');
const { test } = require('node:test');

function ambiente(diretorio, quantidade = 2350) {
  const base = {};
  const propriedades = new Map();
  const cache = new Map();
  const contagem = { leituras: 0, gravacoes: 0, propriedades: 0 };
  let agora = '2026-12-10T12:00:00Z';
  let modificacao = 100;
  let alteracaoNaGravacao = false;
  const setAgora = (valor) => { agora = valor; };
  const alterarFonte = () => { modificacao++; };

  function planilha(nome, abas) {
    return {
      getId: () => nome,
      getSheetByName: (aba) => abas[aba] ? folha(aba, abas[aba]) : null
    };
  }

  function folha(nome, linhas) {
    const largura = () => Math.max(1, ...linhas.map(linha => linha.length));
    return {
      getName: () => nome,
      isSheetHidden: () => true,
      getLastRow: () => linhas.length,
      getLastColumn: largura,
      getMaxRows: () => Math.max(10000, linhas.length),
      getMaxColumns: () => 30,
      getRange(linha, coluna, altura = 1, tamanho = 1) {
        const ler = (display) => {
          contagem.leituras++;
          return Array.from({ length: altura }, (_, i) =>
            Array.from({ length: tamanho }, (_, j) => {
              const valor = linhas[linha - 1 + i]?.[coluna - 1 + j] ?? '';
              return display ? String(valor) : valor;
            })
          );
        };
        return {
          getValues: () => ler(false),
          getDisplayValues: () => ler(true),
          setValues(valores) {
            contagem.gravacoes++;
            if (alteracaoNaGravacao) throw new Error('Falha simulada de gravação');
            valores.forEach((valoresLinha, i) => {
              linhas[linha - 1 + i] ??= [];
              valoresLinha.forEach((valor, j) => { linhas[linha - 1 + i][coluna - 1 + j] = valor; });
            });
          },
          setNumberFormat() {},
          clearContent() {},
        };
      }
    };
  }

  base.FONTEpainel = [Array(21).fill('')];
  base.AGENDA = [[], []];
  base.GESTORES = [['SETOR', 'NOME', 'E-MAIL']];
  base['Escala médica'] = [['DATA']];
  base.BASE_INDICADOR_ASO = [['MATRÍCULA']];
  base._CONFIG_ASOS = [['CHAVE', 'VALOR', 'DESCRIÇÃO', 'RESPONSÁVEL']];

  for (let i = 0; i < quantidade; i++) {
    const matricula = String(3000 + i);
    const funcao = ['Técnico em Radiologia', 'Enfermeiro assistencial', 'Técnico de manutenção'][i % 3];
    const linha = [matricula, '200' + matricula, 'Pessoa fictícia ' + matricula + ' de Almeida Silva',
      funcao, 'Unidade de atendimento com nome extenso', i % 7 === 6 ? 'Férias' : 'Ativo',
      '2025-02-10', i % 3 === 0 ? '2026-06-12' : '2026-02-12', 'Periódico'];
    base.FONTEpainel.push(linha);
    for (const [data, status] of [
      [linha[6], 'ASO realizado'],
      [linha[7], 'ASO realizado'],
      [i % 2 ? '2027-02-16' : '2026-12-16', i % 5 === 0 ? 'Cancelado' : 'Agendado']
    ]) {
      const evento = Array(20).fill('');
      evento[3] = data;
      evento[6] = 'Periódico';
      evento[7] = matricula;
      evento[12] = status;
      base.AGENDA.push(evento);
    }
  }

  const agendaOrigem = { AGENDA: structuredClone(base.AGENDA), GESTORES: base.GESTORES };
  const escalaOrigem = { 'Página1': base['Escala médica'] };
  const blob = (valor) => {
    const bytes = Buffer.from(valor);
    return { getBytes: () => bytes, getDataAsString: () => bytes.toString() };
  };
  const codigos = fs.readdirSync(diretorio).filter(f => f.endsWith('.gs')).sort()
    .map(f => new vm.Script(fs.readFileSync(path.join(diretorio, f), 'utf8'), { filename: f }));
  const proibir = new Proxy({}, { get() { throw new Error('Acesso externo durante teste'); } });

  function executar(expressao) {
    class DataDeTeste extends Date {
      constructor(...partes) { super(...(partes.length ? partes : [agora])); }
      static now() { return new Date(agora).getTime(); }
    }
    const contexto = vm.createContext({
      Date: DataDeTeste,
      Session: { getScriptTimeZone: () => 'America/Sao_Paulo' },
      console: { log() {}, warn() {} },
      SpreadsheetApp: {
        getActiveSpreadsheet: () => planilha('Base sintética', base),
        openById: (id) => id.includes('NJLl') ? planilha('Agenda sintética', agendaOrigem) : planilha('Escala sintética', escalaOrigem),
        flush() {}
      },
      DriveApp: { getFileById: () => ({ getLastUpdated: () => new Date(modificacao) }) },
      GmailApp: proibir,
      UrlFetchApp: proibir,
      LockService: { getScriptLock: () => ({ tryLock: () => true, releaseLock() {} }) },
      Utilities: {
        newBlob: blob,
        getUuid: crypto.randomUUID,
        gzip: entrada => blob(zlib.gzipSync(entrada.getBytes())),
        ungzip: entrada => blob(zlib.gunzipSync(entrada.getBytes())),
        base64Encode: entrada => Buffer.from(entrada).toString('base64'),
        base64Decode: entrada => Buffer.from(entrada, 'base64'),
        DigestAlgorithm: { SHA_256: 'sha256' },
        Charset: { UTF_8: 'utf8' },
        computeDigest: (algoritmo, valor) => crypto.createHash(algoritmo).update(valor).digest(),
        formatDate: (data, _, formato) => {
          const iso = new Date(data.getTime() - 3 * 3600000).toISOString();
          const [ano, mes, dia] = iso.slice(0, 10).split('-');
          const hora = iso.slice(11, 19);
          return ({
            'yyyy': ano, 'yyyy-MM': ano + '-' + mes, 'yyyy-MM-dd': iso.slice(0, 10),
            "yyyy-MM-dd'T'HH:mm:ss": iso.slice(0, 19), 'dd/MM/yyyy': dia + '/' + mes + '/' + ano,
            'dd/MM/yyyy HH:mm:ss': dia + '/' + mes + '/' + ano + ' ' + hora,
            'yyyy-MM-dd HH:mm:ss': iso.slice(0, 10) + ' ' + hora
          })[formato] ?? iso;
        }
      },
      CacheService: { getScriptCache: () => ({
        get: k => cache.get(k),
        getAll: chaves => Object.fromEntries(chaves.map(k => [k, cache.get(k)])),
        put: (k, v) => cache.set(k, v),
        putAll: itens => Object.entries(itens).forEach(([k, v]) => cache.set(k, v)),
        remove: k => cache.delete(k)
      }) },
      PropertiesService: { getScriptProperties: () => ({
        getProperty: k => propriedades.get(k),
        getProperties: () => {
          contagem.propriedades++;
          return Object.fromEntries(propriedades);
        },
        setProperty: (k, v) => propriedades.set(k, v),
        setProperties: itens => Object.entries(itens).forEach(([k, v]) => propriedades.set(k, v)),
        deleteProperty: k => propriedades.delete(k)
      }) }
    });
    codigos.forEach(codigo => codigo.runInContext(contexto));
    return JSON.parse(JSON.stringify(vm.runInContext(expressao, contexto)));
  }

  return { executar, cache, contagem, base, propriedades, setAgora, alterarFonte,
    falharGravacao: () => { alteracaoNaGravacao = true; } };
}

module.exports = { ambiente };

if (require.main === module) {
  const pasta = path.resolve(__dirname, '..');
  const periodo = '"2026-12-01","2027-02-28"';

  test('regressões de regras existentes', () => {
    const { executar } = ambiente(pasta, 30);
    assert.equal(executar('testarCiclosV16()').length, 15);
    const resultado = executar('executarRegressaoRegrasConvocacaoV14()');
    assert.deepEqual(resultado.resultados.filter(t => !t.ok), []);
    const comparacao = executar('executarRegressaoV13("2026-12-01","2026-12-31")');
    assert.deepEqual(comparacao.divergencias, []);
  });

  test('ASO anual com vencimento em fevereiro entra na fila de janeiro', () => {
    const { executar, base, setAgora } = ambiente(pasta, 0);
    setAgora('2026-12-29T17:33:00Z');
    const linha = ['9999', '2009999', 'Pessoa de teste', 'COPEIRO(A)', 'Nutrição', 'Ativo',
      '', '2026-02-03', 'Periódico'];
    base.FONTEpainel.push(linha);
    const janeiro = '"2027-01-01","2027-01-31"';
    const fevereiro = '"2027-02-01","2027-02-28"';

    function carregar(periodoTeste, atualizar = false) {
      return executar(`carregarPainelASO("CONVOCAR",${periodoTeste},${atualizar})`);
    }

    const previstasJaneiro = carregar(janeiro).modulo.convocar.todos;
    const previstasFevereiro = carregar(fevereiro).modulo.convocar.todos;
    assert.deepEqual(
      [...previstasJaneiro, ...previstasFevereiro].map(c => c.dataConvocarBR),
      ['01/01/2027']
    );
    assert.equal(previstasJaneiro.length, 1);
    assert.equal(previstasFevereiro.length, 0);
    const [aso] = previstasJaneiro;
    assert.equal(aso.mat, '9999');
    assert.equal(aso.proximoVencimentoBR, '03/02/2027');
    assert.equal(aso.grupoConvocacao, 'Pendente de agendamento');
    assert.equal(aso.dataAgendada, '');

    carregar(janeiro, true);
    const configuracao = base._CONFIG_ASOS.find(([chave]) => chave === 'REVISAO_REGRA_CICLO');
    configuracao[1] = 'V16';
    linha[12] = '2027-02-01';
    linha[13] = '2027-02-01';
    linha[19] = 2;
    assert.equal(carregar(janeiro, true).fontesIguais, false);
    assert.deepEqual(linha.slice(11, 14).map(data => data.toLocaleDateString('pt-BR')),
      ['03/02/2027', '01/01/2027', '01/01/2027']);
    assert.equal(linha[19], 1);
    assert.equal(carregar(janeiro, true).fontesIguais, true);
  });

  test('carga inicial corresponde aos módulos e não calcula indicadores ou lê outros módulos', () => {
    const { executar, cache } = ambiente(pasta);
    const dados = executar(`carregarPainelASO("CONVOCAR",${periodo},false)`);
    assert.equal(dados.resumo.dashboard.totalConvocar, dados.modulo.convocar.todos.length);
    assert.ok(dados.resumo.dashboard.totalColaboradores >= 2300);
    assert.ok(![...cache.keys()].some(chave => /INDICADORES|PRIORIDADE|COLABORADORES/.test(chave)));
    const candidatos = executar(`obterModuloPortalV13("CONVOCAR",${periodo},false)`).convocar.todos;
    assert.deepEqual(candidatos.map(item => item.mat), dados.modulo.convocar.todos.map(item => item.mat));
    assert.ok(JSON.stringify(dados.modulo.convocar.todos).length < JSON.stringify(candidatos).length / 2);
    dados.modulo.convocar.todos.forEach(({ grupoComplementar, ...linha }, indice) => {
      Object.keys(linha).forEach(campo => assert.equal(linha[campo], candidatos[indice][campo]));
    });
    const pendencias = executar(`obterModuloInterfaceASO("PENDENCIAS",${periodo})`).pendencias;
    assert.equal(dados.resumo.dashboard.totalFaltosos,
      pendencias.necessitaReconvocacao.length + pendencias.agendadosReagendados.length);
    const indicadores = executar('obterModuloInterfaceASO("INDICADORES","2027-01-01","2027-12-31")');
    assert.equal(indicadores.indicadores.ano, 2027);
    assert.equal(indicadores.mesesGrafico.length, 12);
    assert.ok(executar('consultarDiagnosticoASO("3000")').resultados[0].eventosAgenda.length);
  });

  test('consulta assistida só processa o histórico das matrículas encontradas', () => {
    const { executar, contagem } = ambiente(pasta, 40);
    const inicio = contagem.leituras;
    assert.deepEqual(executar('consultarDiagnosticoASO("pessoa inexistente")').resultados, []);
    assert.equal(contagem.leituras - inicio, 2);
    const consulta = executar('consultarDiagnosticoASO("2003000")').resultados;
    assert.equal(consulta.length, 1);
    assert.equal(consulta[0].matricula, '3000');
    assert.deepEqual(consulta[0].eventosAgenda.map(evento => evento.linhaAgenda), [3, 4, 5]);
  });

  test('cache distingue períodos, revisão da base e mudança de dia', () => {
    const ambienteTeste = ambiente(pasta, 30);
    const { executar, contagem, setAgora } = ambienteTeste;
    executar(`carregarPainelASO("CONVOCAR",${periodo},false)`);
    const leituras = contagem.leituras;
    executar(`carregarPainelASO("CONVOCAR",${periodo},false)`);
    assert.equal(contagem.leituras, leituras);
    const historico = executar('carregarPainelASO("INDICADORES","2025-01-01","2025-12-31",false)');
    assert.equal(historico.modulo.indicadores.ano, 2025);
    executar('avancarRevisaoCacheV133_()');
    executar(`carregarPainelASO("CONVOCAR",${periodo},false)`);
    const revisado = contagem.leituras;
    assert.ok(revisado > leituras);
    setAgora('2026-12-11T12:00:00Z');
    executar(`carregarPainelASO("CONVOCAR",${periodo},false)`);
    assert.ok(contagem.leituras > revisado);
  });

  test('sincroniza alterações, evita regravar fontes iguais e invalida cache em falha de gravação', () => {
    const { executar, contagem, alterarFonte, falharGravacao } = ambiente(pasta, 30);
    executar(`carregarPainelASO("CONVOCAR",${periodo},true)`);
    const gravacoesIniciais = contagem.gravacoes;
    const revisaoInicial = executar('obterRevisaoCacheV133_()');
    assert.ok(gravacoesIniciais > 0);
    assert.ok(executar(`carregarPainelASO("CONVOCAR",${periodo},true)`).fontesIguais);
    assert.equal(contagem.gravacoes, gravacoesIniciais);
    alterarFonte();
    assert.ok(!executar(`carregarPainelASO("CONVOCAR",${periodo},true)`).fontesIguais);
    assert.ok(contagem.gravacoes > gravacoesIniciais);
    const revisao = executar('obterRevisaoCacheV133_()');
    assert.notEqual(revisao, revisaoInicial);
    alterarFonte();
    falharGravacao();
    assert.throws(() => executar(`carregarPainelASO("CONVOCAR",${periodo},true)`), /Falha simulada/);
    assert.notEqual(executar('obterRevisaoCacheV133_()'), revisao);
  });

  test('PDF e e-mail exigem agendamento e os eventos mantêm a linha real da agenda', () => {
    const { executar } = ambiente(pasta, 30);
    const resultado = executar(`(() => {
      const evento = montarEventosAgendaPorMatriculaV13_().get("3000")[0];
      const colaborador = { mat: "3000", situacao: "Ativo", situacaoNorm: "ATIVO", dataAgendada: "" };
      obterListaAtualizadaParaConvocacao_ = () => [colaborador];
      const email = enviarConvocacoesSelecionadasGestor(["3000"], "gestor@example.invalid", ${periodo});
      return { linha: evento.linhaAgenda, motivo: motivoNaoBaixarConvocacao(colaborador), email };
    })()`);
    assert.equal(resultado.linha, 3);
    assert.equal(resultado.motivo, 'Sem data agendada');
    assert.equal(resultado.email[0].ignorado, true);
  });
  test('gera conteúdo do PDF e reconvoca na conversa original com serviços simulados', () => {
    const { executar } = ambiente(pasta, 10);
    const resultado = executar(`(() => {
      const remetente = "gestor@example.invalid";
      const modelo = {};
      const anexos = [];
      const mensagem = { getTo: () => remetente, getCc: () => "" };
      const arquivo = { setName: () => arquivo, getName: () => "Convocacao.pdf", getUrl: () => "https://example.invalid/pdf" };
      const pdf = { copyBlob: () => pdf, setName: () => pdf };
      const colaborador = {
        mat: "3000", nome: "Pessoa fictícia", funcao: "Enfermeira", setor: "Setor teste",
        situacao: "Ativo", dataAgendada: "2027-02-16", dataAgendadaBR: "16/02/2027"
      };

      const thread = {
        getId: () => "thread-teste",
        getMessages: () => [mensagem],
        replyAll: (texto, opcoes) => anexos.push(opcoes.attachments.length)
      };
      GmailApp = {
        getThreadById: (id) => id === thread.getId() ? thread : null,
        sendEmail: () => { throw new Error("Reconvocação abriu uma conversa nova"); }
      };
      obterListaAtualizadaParaConvocacao_ = () => [colaborador];
      criarContextoGeracaoConvocacoes = () => ({
        ss: { getId: () => "Base fictícia" },
        modeloTemp: {
          getSheetId: () => 1,
          getRange: (chave) => ({
            setValues: (valor) => modelo[chave] = valor,
            setValue: (valor) => modelo[chave] = valor
          })
        },
        pasta: { createFile: (conteudo) => conteudo === pdf ? arquivo : null }
      });
      exportarAbaComoPDF = () => pdf;
      encerrarContextoGeracaoConvocacoes = () => {};
      registrarConvocacaoBaixada = () => {};
      registrarEmailsConvocacaoEnviados = () => {};
      const envio = enviarConvocacoesSelecionadasGestor(["3000"], remetente, ${periodo}, {
        reconvocacao: true, responderThreadId: "thread-teste", dataAnteriorBR: "10/02/2027"
      });
      return { modelo, anexos, envio };
    })()`);
    assert.deepEqual(resultado.anexos, [1]);
    assert.equal(resultado.modelo.C18, '16/02/2027');
    assert.equal(resultado.modelo['C10:C13'][0][0], 'Pessoa fictícia');
    assert.equal(resultado.envio[0].emailEnviado, true);
  });

}
