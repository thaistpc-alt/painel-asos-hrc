# Revisão de desempenho e interface do Painel de ASOs

A revisão parte do commit `39a7d30386b7e913ee8c30d11c1f1331a63ca95f` da branch `codex/revisao-geral-regras-asos`. Esse commit é a referência para comparar os resultados e recuperar a versão anterior.

## Alterações

| Arquivo | Alteração |
|---|---|
| `PerformanceV13.gs`, `PerformanceV13Resumo.gs` | A carga inicial entrega o resumo e o módulo ativo em uma chamada. A Agenda reaproveita a fila calculada para os totais, e o cache armazena uma única lista. As respostas operacionais levam os dados usados na interface. Indicadores e gráfico compartilham o mesmo resultado anual. |
| `Portal.gs` | Os exames complementares reutilizam a fila de convocação já calculada. A consulta assistida limita o processamento do histórico às matrículas encontradas. O histórico de envios permanece atualizado quando os módulos operacionais usam o cache. |
| `ZZ_PerformanceV13_3.gs`, `SincronizacaoBaseV15.gs` | O cache usa o dia de referência e a revisão atual. O botão Atualizar dados verifica as fontes e evita regravações quando as assinaturas permanecem iguais. A função administrativa `atualizarBaseCompletaV15()` continua disponível para forçar uma reconstrução. A sincronização confirma as gravações antes de avançar a revisão e invalida o cache também se falhar após iniciar a escrita. |
| `Index.html`, `PainelInterfaceV15.html` | Módulos carregados são reutilizados na navegação. Trocas de período descartam respostas antigas e limpam seleções do período anterior. O calendário mantém as datas em edição até que o usuário aplique o período. As tabelas usam fontes de 12 ou 13 px nas linhas, com ajustes de largura e espaçamento. |
| `tests/painel-asos.test.cjs` | Testes com dados sintéticos e serviços de planilha, cache, PDF e Gmail simulados. |

A projeção da Agenda inclui o grupo de exame complementar. Assim, o aviso já aparece ao iniciar um envio pela Agenda, inclusive quando a aba Complementares ainda está fechada. A referência da linha física da AGENDA foi corrigida no leitor que parte do cabeçalho detectado.

## Resultados medidos

Tempos em milissegundos. As medições de servidor são medianas de cinco execuções locais com 2.350 colaboradores e 7.050 eventos fictícios. O ensaio usa as duas versões do JavaScript em Node e simula o Sheets e o cache. Os tempos excluem a rede, as cotas e a latência do Apps Script em produção.

| Operação | Cache vazio antes → depois (ms) | Ganho | Cache aquecido antes → depois (ms) | Ganho |
|---|---:|---:|---:|---:|
| Abertura e Agenda | 517,6 → 356,0 | +31,2% | 71,0 → 33,4 | +53,0% |
| Agenda e convocação | 455,6 → 329,4 | +27,7% | 101,5 → 33,8 | +66,7% |
| Pendências | 310,7 → 299,5 | +3,6% | 22,1 → 14,0 | +36,7% |
| A vencer | 292,5 → 291,1 | +0,5% | 11,1 → 11,1 | +0,0% |
| Atrasados | 271,3 → 280,5 | −3,4% | 1,0 → 1,6 | −60,0% |
| Colaboradores | 416,3 → 407,9 | +2,0% | 39,2 → 32,8 | +16,3% |
| Exames complementares | 325,3 → 326,3 | −0,3% | 9,6 → 10,7 | −11,5% |
| Indicadores | 407,7 → 386,7 | +5,2% | 16,3 → 10,0 | +38,7% |
| Atualizar fontes iguais | 915,3 → 386,1 | +57,8% | 879,7 → 43,3 | +95,1% |
| Filtro de prioridade com 1.000 linhas | 2.810,2 → 14,4 | +99,5% | — | — |

A resposta inicial passou de 9.228.963 para 1.490.148 bytes de JSON no mesmo cenário, redução de 83,9%. No teste de fontes iguais, as operações de escrita em intervalos passaram de dez para zero. A quantidade de chamadas para resumo e Agenda passou de duas para uma. Os resultados de Atrasados e Complementares ficaram próximos em valores absolutos e não demonstram ganho de servidor. O ensaio de filtro mede apenas a atualização da tabela em Chromium, sem a espera de digitação.

## Validação

- `node tests/painel-asos.test.cjs` executa 7 cenários. A suíte inclui 21 verificações da regressão de convocação, 15 de ciclos e 16 comparações entre a consulta antiga e a atual.
- Os cenários incluem anos anteriores e 2027, transição anual e radiologia semestral, pendência, demissional, cache, sincronização, consulta assistida, bloqueio de convocação sem data e reconvocação na conversa original com PDF simulado.
- O ensaio em Chromium passou nas sete abas a 1280 × 720, 1366 × 768, 1440 × 900 e 1920 × 1080. Foram verificados o período, cancelamento e aplicação dos filtros, seleção individual e em lote, menu recolhível e ausência de rolagem horizontal ou texto excedendo as células amostradas.
- A produção foi inspecionada para confirmar a abertura da Agenda. As medições comparativas e as capturas de tela usam dados fictícios. A implantação da revisão e as verificações específicas de registros da base real dependem da validação do SESMT. Os testes não dispararam e-mails nem geraram arquivos no Drive de produção.
