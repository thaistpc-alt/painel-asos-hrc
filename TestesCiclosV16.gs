/** Testes sintéticos, sem alterar dados ou enviar e-mails. */
function testarCiclosV16() {
  const results = [];
  function assert(nome, ok) { results.push({nome,ok:!!ok}); if(!ok) throw new Error(nome); }
  const c = {mat:"TESTE",situacao:"Ativo",funcao:"Enfermeiro",periodicidade:12,dataUltimoAso:"2026-02-05",tipoExame:"Periódico",statusAgendaNorm:""};
  const old = {data:"2026-02-05",tipo:"Periódico",ehAsoRealizado:true,status:"ASO Realizado"};
  atualizarCicloOperacionalV16_(c,[old],"2026-12-10");
  assert("Vencimento 2027", c.proximoVencimento==="2027-02-05");
  assert("Convocação somente em fevereiro 2027",c.dataConvocar==="2027-02-01");
  assert("Realização anterior não elimina novo ciclo",!temAsoRealizadoValido(c));
  assert("Planejado sem agendamento",gerarListaConvocar([c],"2027-02-01","2027-02-28")[0].grupoConvocacao==="Pendente de agendamento");
  assert("Sem PDF antes de agendar",!!motivoNaoBaixarConvocacao(c));
  const ag={data:"2027-03-01",tipo:"Periódico",status:""};
  atualizarCicloOperacionalV16_(c,[old,ag],"2026-12-10");
  assert("Agendamento prevalece",gerarListaConvocar([c],"2027-03-01","2027-03-31")[0].grupoConvocacao==="Agendado no período");
  assert("Sem duplicação na fila planejada",gerarListaConvocar([c],"2027-02-01","2027-02-28").length===0);
  assert("Radiologia 15 dias",calcularDataConvocarV15_("2026-07-10","2027-01-10",6)==="2026-12-26");
  assert("Anual normal",calcularDataConvocarV15_("2026-06-10","2027-06-10",12)==="2027-04-10");
  assert("Indicadores do ano selecionado",gerarIndicadores([],"2027-01-01","2027-12-31").ano===2027);
  const anterior={data:"2025-12-01",tipo:"Periódico",ehAsoRealizado:true};
  const falta={data:"2026-02-05",tipo:"Periódico",ehNaoCompareceu:true};
  assert("ASO antigo não encerra pendência posterior",!deveIgnorarPendenciaPorAsoNoAno_({periodicidade:12},[anterior],falta.data));
  assert("Pendência anterior resolvida não reaparece na virada",deveIgnorarPendenciaPorAsoNoAno_({periodicidade:12},[old],falta.data));
  assert("Demissional encerra pendência",deveIgnorarPendenciaPorAsoNoAno_({periodicidade:12},[{data:"2026-03-01",tipo:"Demissional",ehAsoRealizado:true}],falta.data));
  assert("Não repete periódico anual em agendamento do mesmo ano",!(()=>{atualizarCicloOperacionalV16_(c,[old,{data:"2026-12-20",tipo:"Periódico"}],"2026-12-10");return c.dataAgendada;})());
  const rx={periodicidade:6,funcao:"Técnico em Radiologia",dataUltimoAso:"2026-01-10"};
  atualizarCicloOperacionalV16_(rx,[{data:"2026-07-10",tipo:"Periódico"}],"2026-06-10");
  assert("Radiologia permite segundo ciclo no mesmo ano",rx.dataAgendada==="2026-07-10");
  return results;
}
