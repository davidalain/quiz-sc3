/* Configuração do site dos quizzes. Veja LEIA-ME.md.
   endpoint:        quiz da Aula 1 — URL do aplicativo da web do Apps Script (termina em /exec).
   supabaseUrl:     quiz ao vivo — "Project URL" do projeto no Supabase (Project Settings → API).
   supabaseAnonKey: quiz ao vivo — chave "anon" / "public" do mesmo lugar. Pode ficar pública:
                    o banco só deixa ler e gravar o que as regras do esquema.sql permitem. */
window.QUIZ_CONFIG = {
  endpoint: '',
  supabaseUrl: 'https://urturoszfqwvrgoxofqx.supabase.co',
  supabaseAnonKey: 'sb_publishable_7nAYftxVkBc8lOMZHvaqmw_YNzAuHOg'
};
