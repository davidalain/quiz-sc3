/* Quiz ao vivo · painel do professor (MobLab 2.0 · Subcurso 3).
 *
 * Login com e-mail e senha (Supabase Auth); só quem está na tabela "professores" passa.
 * Telas (pelo endereço após #):
 *   #lista              quizzes por aula, com Abrir / Encerrar / Revelar / Zerar
 *   #telao/dia08-s01    para projetar: QR code, link, contador e barras ao vivo
 *   #respostas          respostas por aluno, com exportação em CSV
 *   #estatisticas       % de acerto por seção, pergunta e aluno
 */
(function () {
  'use strict';

  var C = window.QUIZ_CONFIG || {};
  var app = document.getElementById('app');
  var abas = document.getElementById('abas');
  var LETRAS = ['A', 'B', 'C', 'D'];
  var ESTADO = { aguardando: 'Aguardando', aberto: 'Aberto', encerrado: 'Encerrado' };

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function semTags(html) { var d = document.createElement('div'); d.innerHTML = html; return d.textContent; }
  function cartao(h) { app.innerHTML = '<div class="cartao">' + h + '</div>'; }

  if (!C.supabaseUrl || !C.supabaseAnonKey) { cartao('<h1>Painel</h1><p>Preencha supabaseUrl e supabaseAnonKey no config.js (veja o LEIA-ME).</p>'); return; }
  if (!window.supabase || !window.supabase.createClient) { cartao('<h1>Painel</h1><p>Não foi possível carregar a biblioteca do Supabase. Verifique a internet e recarregue.</p>'); return; }

  var sb = window.supabase.createClient(C.supabaseUrl, C.supabaseAnonKey);
  var quizzes = {};            // id → linha da tabela quizzes
  var ordem = [];              // ids em ordem de aula e seção
  var mostrarBarras = {};      // id → true/false (telão)
  var cache = { chave: null, linhas: null };   // v_respostas da última consulta
  var filtro = { aula: undefined, quiz: '' };   // aula: undefined = ainda não escolhida; null = todas
  var iniciado = false;

  // ------------------------------------------------------------ login

  function telaLogin(msg) {
    abas.hidden = true;
    app.innerHTML = '<div class="cartao login"><p class="rotulo">Painel do professor</p><h1>Entrar</h1>' +
      '<form id="form-login" novalidate>' +
      '<label class="campo" for="email">E-mail</label><input type="email" id="email" autocomplete="username" required>' +
      '<label class="campo" for="senha">Senha</label><input type="password" id="senha" autocomplete="current-password" required>' +
      '<p class="aviso" id="aviso" role="alert">' + esc(msg || '') + '</p>' +
      '<div class="acoes"><span></span><button class="botao" type="submit">Entrar</button></div></form></div>';
    document.getElementById('email').focus();
    document.getElementById('form-login').addEventListener('submit', function (ev) {
      ev.preventDefault();
      var bt = ev.target.querySelector('button'); bt.disabled = true;
      sb.auth.signInWithPassword({ email: document.getElementById('email').value.trim(), password: document.getElementById('senha').value })
        .then(function (r) {
          bt.disabled = false;
          if (r.error) { document.getElementById('aviso').textContent = 'E-mail ou senha incorretos.'; return; }
          verificar();
        });
    });
  }

  function verificar() {
    sb.rpc('eh_professor').then(function (r) {
      if (r.error || r.data !== true) {
        sb.auth.signOut();
        telaLogin(r.error ? 'Não foi possível verificar o acesso. Tente de novo.' : 'Este usuário não está na lista de professores.');
        return;
      }
      iniciar();
    });
  }

  document.getElementById('sair').addEventListener('click', function () {
    sb.auth.signOut().then(function () { location.hash = ''; location.reload(); });
  });

  sb.auth.getSession().then(function (r) {
    if (r.data && r.data.session) verificar(); else telaLogin();
  });

  // ------------------------------------------------------------ dados

  function iniciar() {
    if (iniciado) { rota(); return; }
    iniciado = true;
    abas.hidden = false;
    carregarQuizzes().then(function () {
      sb.channel('painel')
        .on('postgres_changes', { event: '*', schema: 'public', table: 'quizzes' }, function (p) {
          if (p.eventType === 'DELETE') { delete quizzes[p.old.id]; ordenar(); }
          else guardar(p.new);
          mudou(p.new || p.old);
        })
        .subscribe(function (st) { if (st === 'SUBSCRIBED') carregarQuizzes().then(rota); });
      setInterval(function () { if (!document.hidden) carregarQuizzes().then(atualizarVista); }, 20000);
      window.addEventListener('hashchange', rota);
      rota();
    });
  }

  function carregarQuizzes() {
    return sb.from('quizzes').select('*').order('aula').order('secao').then(function (r) {
      if (r.error) return;
      r.data.forEach(guardar);
    });
  }
  function guardar(linha) {
    var velho = quizzes[linha.id];
    if (velho && velho.atualizado_em && linha.atualizado_em && new Date(linha.atualizado_em) < new Date(velho.atualizado_em)) return;
    quizzes[linha.id] = linha;
    ordenar();
  }
  function ordenar() {
    ordem = Object.keys(quizzes).sort(function (a, b) {
      var x = quizzes[a], y = quizzes[b];
      return x.aula - y.aula || x.secao - y.secao;
    });
  }
  function aulas() {
    var v = [];
    ordem.forEach(function (id) { if (v.indexOf(quizzes[id].aula) < 0) v.push(quizzes[id].aula); });
    return v;
  }

  var tMudou = null;
  function mudou(linha) {
    var t = vistaAtual();
    if (t.nome === 'respostas' || t.nome === 'estatisticas') {
      if (filtro.aula == null || (linha && linha.aula === filtro.aula)) {
        cache.chave = null;
        clearTimeout(tMudou); tMudou = setTimeout(rota, 1200);   // junta vários envios seguidos
      }
      return;
    }
    atualizarVista();
  }

  function acao(nome, id) {
    var q = quizzes[id];
    if (nome === 'zerar' && !confirm('Apagar as ' + q.total + ' respostas de "' + q.titulo + '" e voltar ao início?')) return;
    if (nome === 'revelar' && q.estado === 'aberto' && !confirm('O quiz ainda está aberto. Encerrar e revelar as respostas certas?')) return;
    sb.rpc(nome, { p_quiz: id }).then(function (r) {
      if (r.error) { alert('Não foi possível ' + nome + ': ' + r.error.message); return; }
      carregarQuizzes().then(atualizarVista);
    });
  }

  // ------------------------------------------------------------ rotas

  function vistaAtual() {
    var h = location.hash.replace(/^#/, '');
    var p = h.split('/');
    if (p[0] === 'telao' && quizzes[p[1]]) return { nome: 'telao', id: p[1] };
    if (p[0] === 'respostas' || p[0] === 'estatisticas') return { nome: p[0] };
    return { nome: 'lista' };
  }
  function rota() {
    var t = vistaAtual();
    document.body.classList.toggle('telao-cheio', t.nome === 'telao' && !!document.fullscreenElement);
    abas.querySelectorAll('a').forEach(function (a) {
      a.classList.toggle('ativa', a.getAttribute('href') === '#' + t.nome);
    });
    if (t.nome === 'telao') telao(t.id, true);
    else if (t.nome === 'respostas') respostas();
    else if (t.nome === 'estatisticas') estatisticas();
    else lista();
  }
  function atualizarVista() {
    var t = vistaAtual();
    if (t.nome === 'telao') telao(t.id, false);
    else if (t.nome === 'lista') lista();
  }

  function selo(q) { return '<span class="selo ' + q.estado + '">' + ESTADO[q.estado] + (q.revelado ? ' · revelado' : '') + '</span>'; }
  function botoesAcao(q) {
    var h = '';
    if (q.estado !== 'aberto') h += '<button class="botao pequeno verde" data-acao="abrir" data-id="' + q.id + '">' + (q.estado === 'aguardando' ? 'Abrir' : 'Reabrir') + '</button>';
    else h += '<button class="botao pequeno" data-acao="encerrar" data-id="' + q.id + '">Encerrar</button>';
    if (!q.revelado && q.estado !== 'aguardando') h += '<button class="botao pequeno secundario" data-acao="revelar" data-id="' + q.id + '">Revelar</button>';
    return h;
  }
  function ligarAcoes() {
    app.querySelectorAll('[data-acao]').forEach(function (b) {
      b.addEventListener('click', function () { acao(b.dataset.acao, b.dataset.id); });
    });
  }

  // ------------------------------------------------------------ lista

  function lista() {
    if (!ordem.length) {
      cartao('<p class="rotulo">Quizzes</p><h1>Nenhum quiz carregado</h1><p class="sub">Gere o SQL com gerar_aovivo.py e cole no SQL Editor do Supabase (veja o LEIA-ME).</p>');
      return;
    }
    var h = '<p class="rotulo">Quizzes ao vivo</p><h1>Quizzes</h1>';
    aulas().forEach(function (a) {
      h += '<section class="aula"><h2>Aula ' + a + '</h2>';
      ordem.forEach(function (id) {
        var q = quizzes[id];
        if (q.aula !== a) return;
        h += '<div class="linha-quiz"><div class="nome"><b>Seção ' + q.secao + '</b> · ' + esc(q.titulo) + '</div>' +
          '<div class="info">' + selo(q) + '<span>' + q.total + (q.total === 1 ? ' resposta' : ' respostas') + '</span></div>' +
          '<div class="botoes"><a class="botao pequeno secundario" href="#telao/' + q.id + '">Telão</a>' + botoesAcao(q) +
          (q.total || q.estado !== 'aguardando' ? '<button class="botao pequeno perigo" data-acao="zerar" data-id="' + q.id + '">Zerar</button>' : '') +
          '</div></div>';
      });
      h += '</section>';
    });
    cartao(h);
    ligarAcoes();
  }

  // ------------------------------------------------------------ telão

  function linkAluno(id) { return new URL('./?q=' + encodeURIComponent(id), location.href).href; }

  function qrSvg(texto) {
    if (typeof window.qrcode !== 'function') return '';
    var qr = window.qrcode(0, 'M');
    qr.addData(texto); qr.make();
    return qr.createSvgTag({ cellSize: 8, margin: 2, scalable: true });
  }

  function barrasTelao(q) {
    var gab = q.revelado ? q.gabarito_revelado : null;
    return q.perguntas.map(function (p, i) {
      var cont = (q.contagem && q.contagem[i]) || [0, 0, 0, 0];
      var tot = cont.reduce(function (x, y) { return x + y; }, 0) || 1;
      return '<section class="pergunta"><h2><b>' + (i + 1) + '.</b> ' + p.html + '</h2><div class="barras">' +
        p.alternativas.map(function (a) {
          var j = LETRAS.indexOf(a.letra), n = cont[j] || 0, pct = Math.round(100 * n / tot);
          return '<div class="barra-alt' + (gab && gab[i] === a.letra ? ' certa' : '') + '"><span class="letra">' + a.letra + '</span>' +
            '<span>' + a.html + '</span><span class="pct">' + pct + '% <small>(' + n + ')</small></span>' +
            '<span class="trilho"><i style="width:' + pct + '%"></i></span></div>';
        }).join('') + '</div></section>';
    }).join('');
  }

  function telao(id, completo) {
    var q = quizzes[id];
    var ver = mostrarBarras[id] != null ? mostrarBarras[id] : q.estado !== 'aberto';
    var i = ordem.indexOf(id), ant = ordem[i - 1], prox = ordem[i + 1];
    var direita = '<p class="rotulo">Aula ' + q.aula + ' · Seção ' + q.secao + '</p><h1>' + esc(q.titulo) + '</h1>' +
      (ver ? barrasTelao(q)
           : '<div class="oculto">Barras ocultas enquanto o quiz está aberto, para a turma não copiar a resposta da maioria.</div>');
    var botoes = botoesAcao(q) +
      '<button class="botao pequeno secundario" id="ver-barras">' + (ver ? 'Ocultar barras' : 'Mostrar barras') + '</button>';
    var contador = '<strong>' + q.total + '</strong><span>' + (q.total === 1 ? 'resposta' : 'respostas') + '</span>';

    var existente = document.getElementById('telao-' + id);
    if (!completo && existente) {   // só o que muda: não pisca o QR code
      document.getElementById('t-selo').innerHTML = selo(q);
      document.getElementById('t-contador').innerHTML = contador;
      document.getElementById('t-botoes').innerHTML = botoes;
      document.getElementById('t-direita').innerHTML = direita;
      ligarTelao(id);
      return;
    }
    var url = linkAluno(id);
    app.innerHTML =
      '<div class="navega">' +
      '<a class="botao pequeno secundario" href="#lista">← Quizzes</a>' +
      '<span>' + (ant ? '<a class="botao pequeno secundario" href="#telao/' + ant + '">‹ Anterior</a> ' : '') +
      (prox ? '<a class="botao pequeno secundario" href="#telao/' + prox + '">Próxima ›</a> ' : '') +
      '<button class="botao pequeno secundario" id="tela-cheia">Tela cheia</button></span></div>' +
      '<div class="cartao telao" id="telao-' + id + '">' +
      '<div class="lado"><div class="qr">' + qrSvg(url) + '</div>' +
      '<div class="endereco">' + esc(url.replace(/^https?:\/\//, '')) + '</div>' +
      '<div id="t-selo">' + selo(q) + '</div>' +
      '<div class="contador-grande" id="t-contador">' + contador + '</div>' +
      '<div class="botoes" id="t-botoes">' + botoes + '</div></div>' +
      '<div id="t-direita">' + direita + '</div></div>';
    document.getElementById('tela-cheia').addEventListener('click', function () {
      if (document.fullscreenElement) document.exitFullscreen(); else document.documentElement.requestFullscreen();
    });
    ligarTelao(id);
  }
  document.addEventListener('fullscreenchange', function () {
    document.body.classList.toggle('telao-cheio', !!document.fullscreenElement && vistaAtual().nome === 'telao');
  });

  function ligarTelao(id) {
    ligarAcoes();
    document.getElementById('ver-barras').addEventListener('click', function () {
      var q = quizzes[id];
      var ver = mostrarBarras[id] != null ? mostrarBarras[id] : q.estado !== 'aberto';
      mostrarBarras[id] = !ver;
      telao(id, false);
    });
  }

  // ------------------------------------------------------------ respostas (v_respostas)

  function buscarRespostas() {
    var chave = String(filtro.aula);
    if (cache.chave === chave) return Promise.resolve(cache.linhas);
    var linhas = [], PAG = 1000;
    function pagina(de) {
      var cons = sb.from('v_respostas').select('*').order('aula').order('secao').order('nome').range(de, de + PAG - 1);
      if (filtro.aula != null) cons = cons.eq('aula', filtro.aula);
      return cons.then(function (r) {
        if (r.error) throw r.error;
        linhas = linhas.concat(r.data);
        return r.data.length === PAG ? pagina(de + PAG) : linhas;
      });
    }
    return pagina(0).then(function (l) { cache = { chave: chave, linhas: l }; return l; });
  }

  function filtros(comQuiz) {
    var as = aulas();
    if (filtro.aula === undefined) filtro.aula = as.length ? as[as.length - 1] : null;
    var h = '<div class="filtros"><label>Aula <select id="f-aula"><option value="">todas</option>' +
      as.map(function (a) { return '<option value="' + a + '"' + (a === filtro.aula ? ' selected' : '') + '>' + a + '</option>'; }).join('') +
      '</select></label>';
    if (comQuiz) {
      h += '<label>Seção <select id="f-quiz"><option value="">todas</option>' +
        ordem.filter(function (id) { return filtro.aula == null || quizzes[id].aula === filtro.aula; }).map(function (id) {
          var q = quizzes[id];
          return '<option value="' + id + '"' + (id === filtro.quiz ? ' selected' : '') + '>' + (filtro.aula == null ? 'Aula ' + q.aula + ' · ' : '') + 'Seção ' + q.secao + ' · ' + esc(q.titulo) + '</option>';
        }).join('') + '</select></label>';
    }
    return h + '</div>';
  }
  function ligarFiltros(depois) {
    document.getElementById('f-aula').addEventListener('change', function (e) {
      filtro.aula = e.target.value === '' ? null : +e.target.value; filtro.quiz = ''; cache.chave = null; depois();
    });
    var fq = document.getElementById('f-quiz');
    if (fq) fq.addEventListener('change', function (e) { filtro.quiz = e.target.value; depois(); });
  }

  function respostas() {
    cartao('<p class="rotulo">Respostas</p><h1>Respostas por aluno</h1>' + filtros(true) + '<p class="carregando">Carregando…</p>');
    ligarFiltros(respostas);
    buscarRespostas().then(function (todas) {
      var linhas = todas.filter(function (r) { return !filtro.quiz || r.quiz_id === filtro.quiz; });
      var maxN = linhas.reduce(function (m, r) { return Math.max(m, r.n_perguntas); }, 0);
      var h = '<p class="rotulo">Respostas</p><h1>Respostas por aluno</h1>' + filtros(true) +
        '<div class="acoes" style="justify-content:flex-start;margin-top:0"><button class="botao pequeno" id="csv">Exportar CSV (' + linhas.length + ' linhas)</button></div>';
      if (!linhas.length) { cartao(h + '<p class="vazio">Nenhuma resposta ainda.</p>'); ligarFiltros(respostas); ligarCsv(linhas); return; }
      h += '<div class="tabela-rolagem"><table class="dados"><thead><tr><th>Nome</th><th>Quiz</th>';
      for (var k = 1; k <= maxN; k++) h += '<th>P' + k + '</th>';
      h += '<th>Acertos</th><th>Enviado</th></tr></thead><tbody>';
      linhas.forEach(function (r) {
        h += '<tr><td>' + esc(r.nome) + '</td><td>A' + r.aula + ' · S' + r.secao + '</td>';
        for (var k = 0; k < maxN; k++) {
          var l = r.respostas[k];
          h += '<td>' + (l ? '<span class="' + (l === r.gabarito[k] ? 'l-certa' : 'l-errada') + '">' + l + '</span>' : '') + '</td>';
        }
        h += '<td class="num">' + r.acertos + '/' + r.n_perguntas + '</td><td class="num">' + new Date(r.enviado_em).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) +
          ' ' + new Date(r.enviado_em).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' }) + '</td></tr>';
      });
      cartao(h + '</tbody></table></div><p class="dica">Letra verde: certa; vermelha: errada. Um aluno que respondeu em dois aparelhos aparece duas vezes.</p>');
      ligarFiltros(respostas);
      ligarCsv(linhas);
    }, function (e) { cartao('<h1>Respostas</h1><p class="aviso">Erro ao carregar: ' + esc(e.message) + '</p>'); });
  }

  function ligarCsv(linhas) {
    document.getElementById('csv').addEventListener('click', function () { baixarCsv(linhas); });
  }
  function baixarCsv(linhas) {
    var maxN = linhas.reduce(function (m, r) { return Math.max(m, r.n_perguntas); }, 0);
    var cab = ['aula', 'secao', 'quiz', 'titulo', 'nome'];
    for (var k = 1; k <= maxN; k++) cab.push('p' + k);
    cab = cab.concat(['gabarito', 'acertos', 'n_perguntas', 'nota_0a10', 'enviado_em']);
    var celula = function (v) {
      var s = String(v == null ? '' : v);
      if (/^[=+\-@]/.test(s)) s = "'" + s;                // não vira fórmula na planilha
      return /[";\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
    };
    var txt = cab.join(';') + '\n' + linhas.map(function (r) {
      var v = [r.aula, r.secao, r.quiz_id, r.titulo, r.nome];
      for (var k = 0; k < maxN; k++) v.push(r.respostas[k] || '');
      v.push(r.gabarito.join(' '), r.acertos, r.n_perguntas,
        (10 * r.acertos / r.n_perguntas).toFixed(1).replace('.', ','), new Date(r.enviado_em).toLocaleString('pt-BR'));
      return v.map(celula).join(';');
    }).join('\n') + '\n';
    var nome = 'quiz-ao-vivo' + (filtro.aula != null ? '-aula' + filtro.aula : '') + (filtro.quiz ? '-' + filtro.quiz : '') + '.csv';
    var a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob(['﻿' + txt], { type: 'text/csv;charset=utf-8' }));
    a.download = nome;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 5000);
  }

  // ------------------------------------------------------------ estatísticas

  function normalizar(nome) {
    return nome.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
  }
  function pctBarra(p) {
    return '<span class="pct-barra' + (p < 50 ? ' baixo' : '') + '"><i style="width:' + p + '%"></i></span>' + p + '%';
  }

  function estatisticas() {
    cartao('<p class="rotulo">Estatísticas</p><h1>Estatísticas de aprendizado</h1>' + filtros(false) + '<p class="carregando">Carregando…</p>');
    ligarFiltros(estatisticas);
    buscarRespostas().then(function (linhas) {
      var h = '<p class="rotulo">Estatísticas</p><h1>Estatísticas de aprendizado</h1>' + filtros(false);
      if (!linhas.length) { cartao(h + '<p class="vazio">Nenhuma resposta ainda.</p>'); ligarFiltros(estatisticas); return; }

      // por quiz e por pergunta
      var porQuiz = {};
      linhas.forEach(function (r) {
        var s = porQuiz[r.quiz_id] || (porQuiz[r.quiz_id] = { r: r, n: 0, acertos: 0, perg: [] });
        s.n++; s.acertos += r.acertos;
        r.gabarito.forEach(function (g, k) {
          var p = s.perg[k] || (s.perg[k] = { certa: g, cont: { A: 0, B: 0, C: 0, D: 0 }, n: 0 });
          p.n++; if (r.respostas[k]) p.cont[r.respostas[k]]++;
        });
      });
      var ids = Object.keys(porQuiz).sort(function (a, b) { var x = porQuiz[a].r, y = porQuiz[b].r; return x.aula - y.aula || x.secao - y.secao; });

      h += '<h3>Por seção</h3><div class="tabela-rolagem"><table class="dados"><thead><tr><th>Seção</th><th>Respostas</th><th>Acerto médio</th></tr></thead><tbody>';
      ids.forEach(function (id) {
        var s = porQuiz[id];
        h += '<tr><td>Aula ' + s.r.aula + ' · Seção ' + s.r.secao + ' — ' + esc(s.r.titulo) + '</td><td class="num">' + s.n + '</td><td>' +
          pctBarra(Math.round(100 * s.acertos / (s.n * s.r.n_perguntas))) + '</td></tr>';
      });
      h += '</tbody></table></div>';

      h += '<h3>Por pergunta</h3><div class="tabela-rolagem"><table class="dados"><thead><tr><th>Pergunta</th><th>Acerto</th><th>Certa</th><th>Erro mais marcado</th></tr></thead><tbody>';
      ids.forEach(function (id) {
        var s = porQuiz[id], q = quizzes[id];
        s.perg.forEach(function (p, k) {
          var pc = Math.round(100 * p.cont[p.certa] / p.n);
          var erro = LETRAS.filter(function (l) { return l !== p.certa; }).sort(function (a, b) { return p.cont[b] - p.cont[a]; })[0];
          var enun = q && q.perguntas[k] ? semTags(q.perguntas[k].html) : '';
          h += '<tr><td><b>A' + s.r.aula + ' · S' + s.r.secao + ' · P' + (k + 1) + '</b> ' + esc(enun.length > 110 ? enun.slice(0, 110) + '…' : enun) + '</td>' +
            '<td>' + pctBarra(pc) + '</td><td class="l-certa">' + p.certa + '</td>' +
            '<td>' + (p.cont[erro] ? '<span class="l-errada">' + erro + '</span> ' + Math.round(100 * p.cont[erro] / p.n) + '%' : '—') + '</td></tr>';
        });
      });
      h += '</tbody></table></div>';

      // por aluno (nome sem acento, minúsculo)
      var alunos = {};
      linhas.forEach(function (r) {
        var k = normalizar(r.nome);
        var a = alunos[k] || (alunos[k] = { nome: r.nome, quizzes: {}, acertos: 0, total: 0 });
        a.quizzes[r.quiz_id] = 1; a.acertos += r.acertos; a.total += r.n_perguntas;
      });
      var lista = Object.keys(alunos).map(function (k) { return alunos[k]; }).sort(function (a, b) { return a.nome.localeCompare(b.nome, 'pt-BR'); });
      h += '<h3>Por aluno (' + lista.length + ')</h3><div class="tabela-rolagem"><table class="dados"><thead><tr><th>Nome</th><th>Seções respondidas</th><th>Acertos</th><th>%</th></tr></thead><tbody>';
      lista.forEach(function (a) {
        h += '<tr><td>' + esc(a.nome) + '</td><td class="num">' + Object.keys(a.quizzes).length + '</td><td class="num">' + a.acertos + '/' + a.total + '</td><td>' +
          pctBarra(Math.round(100 * a.acertos / a.total)) + '</td></tr>';
      });
      cartao(h + '</tbody></table></div>');
      ligarFiltros(estatisticas);
    }, function (e) { cartao('<h1>Estatísticas</h1><p class="aviso">Erro ao carregar: ' + esc(e.message) + '</p>'); });
  }
})();
