# Quizzes do Subcurso 3 · MobLab 2.0

Quizzes online das aulas do Subcurso 3 do MobLab 2.0 (Programa Mover – Linha VI – Conectividade Veicular).

- Aula 1: [dia01/](dia01/)
- Quiz ao vivo (a partir da Aula 8): [ao-vivo/](ao-vivo/) — página do aluno; o painel do professor fica em `ao-vivo/painel.html` e pede login.

O quiz da Aula 1 envia as respostas a um servidor (Google Apps Script), que calcula a nota e as grava numa planilha. O quiz ao vivo usa um banco no Supabase, que recusa respostas com o quiz fechado e só mostra o gabarito depois que o professor o revela. O gabarito não fica neste repositório.

Os arquivos são gerados por `gerar_quiz.py`, a partir dos arquivos `.md` de cada quiz.
