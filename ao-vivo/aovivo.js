/* Quiz ao vivo · página do aluno (MobLab 2.0 · Subcurso 3).
 *
 * ?q=dia08-s01 → um quiz. Sem ?q → lista dos quizzes.
 * Lê a linha do quiz na tabela "quizzes" do Supabase (perguntas, estado, contagem; o gabarito só depois de
 * "Revelar") e recebe cada mudança pelo Realtime. Envia pela função responder(), que o banco recusa
 * com o quiz fechado. Sem login: cada navegador tem um código (dispositivo) guardado no localStorage.
 */
(function () {
  'use strict';

  var C = window.QUIZ_CONFIG || {};
  var app = document.getElementById('app');
  var selo = document.getElementById('selo');
  var LETRAS = ['A', 'B', 'C', 'D'];

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function ler(chave) { try { return JSON.parse(localStorage.getItem(chave) || 'null'); } catch (e) { return null; } }
  function gravar(chave, v) { try { localStorage.setItem(chave, JSON.stringify(v)); } catch (e) { /* sem armazenamento */ } }
  function mensagem(t) { app.innerHTML = '<p class="rotulo">Quiz ao vivo</p><h1>Quiz ao vivo</h1><p class="sub">' + esc(t) + '</p>'; }

  if (!C.supabaseUrl || !C.supabaseAnonKey) { mensagem('O quiz ao vivo ainda não foi configurado.'); return; }
  if (!window.supabase || !window.supabase.createClient) { mensagem('Não foi possível carregar a página. Verifique a internet e recarregue.'); return; }

  var sb = window.supabase.createClient(C.supabaseUrl, C.supabaseAnonKey, { auth: { persistSession: false } });
  var QID = (new URLSearchParams(location.search).get('q') || '').trim();

  // ------------------------------------------------------------ lista (sem ?q)

  if (!QID) {
    sb.from('quizzes').select('id, aula, secao, titulo, estado').order('aula').order('secao').then(function (r) {
      if (r.error) { mensagem('Não foi possível carregar os quizzes. Verifique a internet e recarregue.'); return; }
      var abertos = r.data.filter(function (q) { return q.estado === 'aberto'; });
      var h = '<p class="rotulo">Quiz ao vivo</p><h1>Quizzes do Subcurso 3</h1>';
      h += abertos.length ? '<p class="sub">Aberto agora:</p>' : '<p class="sub">Nenhum quiz aberto agora. Aguarde o professor e use o QR code projetado.</p>';
      h += '<ul class="indice">' + abertos.map(function (q) {
        return '<li><a href="?q=' + encodeURIComponent(q.id) + '">Aula ' + q.aula + ' · Seção ' + q.secao + ' — ' + esc(q.titulo) + '</a></li>';
      }).join('') + '</ul>';
      app.innerHTML = h;
    });
    return;
  }

  // ------------------------------------------------------------ estado

  var DISP = ler('aovivo-dispositivo');
  if (!DISP) { DISP = novoUuid(); gravar('aovivo-dispositivo', DISP); }
  var CHAVE = 'aovivo-' + QID;
  var local = ler(CHAVE) || {};             // { marcadas: [...], enviadas: [...]|null, editando: bool }
  var nome = ler('aovivo-nome') || '';      // o mesmo nome em todos os quizzes
  var q = null;                             // linha do quiz no banco
  var enviando = false, aviso = '', vistaAtual = '', conectado = true;

  function novoUuid() {
    if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
    var b = new Uint8Array(16);
    (window.crypto || window.msCrypto).getRandomValues(b);
    b[6] = (b[6] & 15) | 64; b[8] = (b[8] & 63) | 128;
    var h = Array.prototype.map.call(b, function (x) { return (x + 256).toString(16).slice(1); }).join('');
    return h.slice(0, 8) + '-' + h.slice(8, 12) + '-' + h.slice(12, 16) + '-' + h.slice(16, 20) + '-' + h.slice(20);
  }
  function salvarLocal() { gravar(CHAVE, local); }
  function normalizarLocal() {
    var n = q.perguntas.length;
    if (!local.marcadas || local.marcadas.length !== n) local.marcadas = new Array(n).fill(null);
    if (local.enviadas && local.enviadas.length !== n) local.enviadas = null;
    if (q.total === 0 && local.enviadas) local.enviadas = null;   // o professor zerou o quiz
  }

  // ------------------------------------------------------------ banco

  function buscar() {
    return sb.from('quizzes').select('*').eq('id', QID).maybeSingle().then(function (r) {
      if (r.error) { conexao(false); return; }
      if (!r.data) { mensagem('Quiz não encontrado. Confira o link ou use o QR code projetado.'); selo.hidden = true; return; }
      conexao(true);
      aplicar(r.data);
    });
  }
  function aplicar(novo) {
    if (q && novo.atualizado_em && q.atualizado_em && new Date(novo.atualizado_em) < new Date(q.atualizado_em)) return;
    q = novo;
    normalizarLocal();
    render();
  }
  function conexao(ok) {
    if (conectado === ok) return;
    conectado = ok;
    if (q) render();
  }

  sb.channel('quiz-' + QID)
    .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'quizzes', filter: 'id=eq.' + QID },
        function (p) { if (p.new && p.new.id === QID) aplicar(p.new); })
    .subscribe(function (st) {
      if (st === 'SUBSCRIBED') buscar();                       // (re)conectou: pega o estado atual
      else if (st === 'CHANNEL_ERROR' || st === 'TIMED_OUT') conexao(false);
    });
  // Reserva: celular que dormiu ou rede que caiu sem avisar.
  setInterval(function () { if (!document.hidden) buscar(); }, 15000);
  document.addEventListener('visibilitychange', function () { if (!document.hidden) buscar(); });
  buscar();

  // ------------------------------------------------------------ telas

  function vista() {
    var enviou = !!local.enviadas;
    if (q.estado === 'aguardando') return 'aguardando';
    if (q.estado === 'aberto' && (!enviou || local.editando)) return 'formulario';
    if (!enviou) return 'perdeu';
    return 'resultado-' + q.estado + (q.revelado ? '-revelado' : '');
  }

  function topo() {
    selo.hidden = false;
    if (!conectado) { selo.className = 'selo offline'; selo.textContent = 'Sem conexão'; return; }
    var m = { aguardando: 'Aguardando', aberto: 'Aberto', encerrado: 'Encerrado' }[q.estado];
    selo.className = 'selo ' + q.estado; selo.textContent = m;
  }

  function cabecalho() {
    return '<p class="rotulo">Aula ' + q.aula + ' · Seção ' + q.secao + '</p><h1>' + esc(q.titulo) + '</h1>';
  }

  function campoNome() {
    return '<label class="campo" for="nome">Nome completo</label>' +
      '<input type="text" id="nome" autocomplete="name" maxlength="120" value="' + esc(nome) + '">';
  }

  function formulario() {
    return q.perguntas.map(function (p, i) {
      return '<section class="pergunta"><h2><b>' + (i + 1) + '.</b> ' + p.html + '</h2>' +
        '<div class="opcoes" role="radiogroup" aria-label="Pergunta ' + (i + 1) + '">' +
        p.alternativas.map(function (a) {
          return '<button type="button" class="opcao" role="radio" data-p="' + i + '" data-l="' + a.letra + '" aria-checked="' +
            (local.marcadas[i] === a.letra) + '"><span class="letra">' + a.letra + '</span><span>' + a.html + '</span></button>';
        }).join('') + '</div></section>';
    }).join('');
  }

  function barras() {
    var gab = q.revelado ? q.gabarito_revelado : null, acertos = 0, h = '';
    q.perguntas.forEach(function (p, i) {
      var cont = (q.contagem && q.contagem[i]) || [0, 0, 0, 0];
      var tot = cont.reduce(function (x, y) { return x + y; }, 0) || 1;
      var minha = local.enviadas ? local.enviadas[i] : null, certa = gab ? gab[i] : null;
      if (certa && minha === certa) acertos++;
      var marca = !certa || !minha ? '' : (minha === certa
        ? '<span class="selo-acerto sim">✓ você acertou</span>' : '<span class="selo-acerto nao">✗ você errou</span>');
      h += '<section class="pergunta"><h2><b>' + (i + 1) + '.</b> ' + p.html + ' ' + marca + '</h2><div class="barras">';
      p.alternativas.forEach(function (a) {
        var j = LETRAS.indexOf(a.letra), pct = Math.round(100 * (cont[j] || 0) / tot);
        var cls = 'barra-alt' + (a.letra === minha ? ' sua' : '') + (a.letra === certa ? ' certa' : '') +
          (certa && a.letra === minha && minha !== certa ? ' errada-sua' : '');
        h += '<div class="' + cls + '"><span class="letra">' + a.letra + '</span><span>' + a.html +
          (a.letra === minha ? '<span class="minha">sua resposta</span>' : '') + '</span><span class="pct">' + pct + '%</span>' +
          '<span class="trilho"><i style="width:' + pct + '%"></i></span></div>';
      });
      h += '</div></section>';
    });
    return { html: h, acertos: acertos };
  }

  function totalTurma() {
    return '<p class="nota-turma">' + q.total + (q.total === 1 ? ' resposta' : ' respostas') + ' da turma' +
      (q.estado === 'aberto' ? ' · atualiza ao vivo' : '') + '</p>';
  }

  function render() {
    topo();
    var v = vista();
    // No formulário, só redesenha quando muda de tela: não apaga o que o aluno está digitando.
    if (v === 'formulario' && vistaAtual === 'formulario') return;
    vistaAtual = v;
    var h = cabecalho(), n = q.perguntas.length;

    if (v === 'aguardando') {
      h += '<div class="faixa carregando">Aguardando o professor abrir o quiz. As perguntas aparecem aqui sozinhas.</div>' +
        campoNome() + '<p class="dica">Você já pode digitar seu nome enquanto espera.</p>';
    } else if (v === 'formulario') {
      h += '<p class="sub">Marque uma alternativa em cada pergunta e envie. Enquanto o quiz estiver aberto, você pode trocar suas respostas.</p>' +
        campoNome() + formulario() +
        '<p class="aviso" id="aviso" role="alert"></p>' +
        '<button class="botao largo" id="enviar" type="button"></button>' +
        '<p class="dica" id="progresso"></p>';
    } else if (v === 'perdeu') {
      h += '<div class="faixa fechado">O quiz foi encerrado antes do seu envio.</div>' + totalTurma() + barras().html;
    } else {
      var b = barras();
      if (q.estado === 'aberto') h += '<div class="faixa ok">✓ Respostas enviadas' + (nome ? ', ' + esc(nome.split(' ')[0]) : '') + '. Veja como a turma está respondendo.</div>';
      else if (!q.revelado) h += '<div class="faixa fechado">Quiz encerrado. Aguarde o professor revelar as respostas certas.</div>';
      else h += '<div class="placar"><strong>' + b.acertos + ' de ' + n + '</strong><span>' + (b.acertos === 1 ? 'acerto' : 'acertos') + '</span></div>';
      h += totalTurma() + b.html;
      if (q.estado === 'aberto') h += '<button class="botao secundario largo" id="trocar" type="button">Trocar minhas respostas</button>';
    }
    app.innerHTML = h;
    ligar();
  }

  function atualizarForm() {
    var feitas = local.marcadas.filter(function (m) { return m; }).length, n = local.marcadas.length;
    var bt = document.getElementById('enviar');
    bt.disabled = enviando || feitas < n;
    bt.textContent = enviando ? 'Enviando…' : (local.enviadas ? 'Enviar novas respostas' : 'Enviar respostas');
    document.getElementById('progresso').textContent = feitas + ' de ' + n + ' respondidas';
    document.getElementById('aviso').textContent = aviso;
  }

  function ligar() {
    var campo = document.getElementById('nome');
    if (campo) campo.addEventListener('input', function () { nome = campo.value; gravar('aovivo-nome', nome); });
    app.querySelectorAll('.opcao').forEach(function (bt) {
      bt.addEventListener('click', function () {
        var i = +bt.dataset.p;
        local.marcadas[i] = bt.dataset.l; salvarLocal(); aviso = '';
        bt.parentNode.querySelectorAll('.opcao').forEach(function (o) { o.setAttribute('aria-checked', String(o === bt)); });
        atualizarForm();
      });
    });
    var env = document.getElementById('enviar');
    if (env) { env.addEventListener('click', enviar); atualizarForm(); }
    var tr = document.getElementById('trocar');
    if (tr) tr.addEventListener('click', function () {
      local.editando = true; local.marcadas = local.enviadas.slice(); salvarLocal(); render();
    });
  }

  function enviar() {
    var limpo = nome.trim().replace(/\s+/g, ' ');
    if (limpo.split(' ').length < 2) {
      aviso = 'Digite seu nome completo (nome e sobrenome).'; atualizarForm();
      document.getElementById('nome').focus(); return;
    }
    nome = limpo; gravar('aovivo-nome', nome);
    enviando = true; aviso = ''; atualizarForm();
    var resp = local.marcadas.slice();
    sb.rpc('responder', { p_quiz: QID, p_dispositivo: DISP, p_nome: nome, p_respostas: resp }).then(function (r) {
      enviando = false;
      if (r.error) {
        var m = r.error.message || '';
        aviso = m.indexOf('quiz_fechado') >= 0 ? 'O quiz foi encerrado antes do seu envio.'
          : m.indexOf('nome_invalido') >= 0 ? 'Digite seu nome completo (nome e sobrenome).'
          : 'Não foi possível enviar. Verifique a internet e tente de novo.';
        if (document.getElementById('enviar')) atualizarForm();
        buscar();
        return;
      }
      local.enviadas = resp; local.editando = false; salvarLocal();
      window.scrollTo(0, 0);
      render();
      buscar();
    }, function () {
      enviando = false; aviso = 'Não foi possível enviar. Verifique a internet e tente de novo.';
      if (document.getElementById('enviar')) atualizarForm();
    });
  }
})();
