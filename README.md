# Libra

Balanceador de saldo entre duas contas (RBC e EQ Bank). É um app web de arquivo único (`index.html`), em português, que funciona offline no navegador.

## O que faz
- **Início:** saldo de hoje, próximo passo do plano e contas dos próximos 7 dias.
- **Calendário em cartões:** saldo dia a dia de cada banco, com os lançamentos de cada dia.
- **Lançamentos:** despesas, receitas e transferências, que podem ser únicas, semanais, quinzenais ou mensais.
- **Banco automático:** a despesa vai para o banco com mais folga nos próximos 35 dias.
- **Plano de transferências:** sugestões no formato `⚠️ $X EQ ➡ RBC`, ou `🚫` quando falta receita.
- **Importar CSV:** compara com os lançamentos existentes e mostra só o que é novo ou mudou.
- **Edição de uma ocorrência:** dá para mudar "só este" ou "este e os próximos".
- **Atualizar saldo de hoje:** ajusta a projeção pelo saldo real e marca o que já foi pago.
- **Previsão:** gráfico de 30, 60 ou 90 dias, simulador "E se…" e meta de sobra.

## Layout de PC
Em telas a partir de 1000 px, o Início vira uma grade **Dia | RBC | EQ**, com a barra "+ Novo" no topo, um painel lateral (Plano, Próximos 7 dias, Meta) e o total de cada banco. No celular, o layout continua em cartões.

## Importar extrato do banco
Em Lançamentos, use *Importar extrato do banco* com o CSV do RBC e/ou do EQ. O app marca como pago o que bate com o previsto (usando valor, data, nome e o que aprendeu antes), junta as transferências entre RBC e EQ, oferece lançar os novos (as transferências internas do EQ entram como poupança) e ajusta o saldo real do EQ pelo saldo do extrato. Linhas já importadas não se repetem.

## Sincronização (PC e celular)
Você pode sincronizar opcionalmente pelo seu próprio Supabase:
1. Rode `supabase.sql` no SQL Editor do projeto.
2. Vá em Ajustes → Sincronizar → *Criar sincronização*, cole a Project URL, a chave pública (publishable/anon) e uma senha.
3. No outro aparelho, vá em *Entrar numa sincronização*, cole o código de conexão e use a mesma senha.

Os dados vão criptografados (AES-GCM 256, chave PBKDF2 da senha). O Supabase guarda só o bloco cifrado, e o controle de versão detecta conflitos.

## Segurança
- Nenhum dado sai do aparelho. Não há servidor nem chamadas de rede, a não ser a fonte do Google Fonts.
- Com o **PIN** ativo (mínimo de 4 dígitos), os dados no `localStorage` ficam criptografados com AES-GCM 256 usando uma chave-mestra aleatória. O PIN (PBKDF2-SHA256, 310 mil iterações) e a **digital** (WebAuthn com extensão PRF) só protegem essa chave. O app também bloqueia sozinho.
- **Backup:** fica em Ajustes, com os botões *Criar backup* e *Restaurar backup*. O arquivo é sempre criptografado com uma senha de no mínimo 8 caracteres, e você escolhe onde salvá-lo: no PC aparece a janela de salvar, e no celular aparece a tela de compartilhar (Arquivos, Drive…).
- Todo dado restaurado ou carregado é validado antes de ser usado.

> Se você esquecer o PIN, os dados do aparelho não podem ser recuperados. Mantenha um backup em arquivo.

## Uso
Acesse pelo GitHub Pages. No celular, use **Instalar app** (em Ajustes) ou **Adicionar à tela inicial** no menu do navegador.

## App instalável (PWA)
- `manifest.webmanifest` define nome, ícones e tela cheia.
- `sw.js` guarda o app no aparelho para funcionar **sem internet**. A página busca a versão nova quando há conexão e cai para a cópia salva quando não há.
- `icons/` traz o ícone normal, o adaptável (maskable) e o da Apple.
