# 🧺 Despensa de Casa

App de despensa doméstica compartilhada: escaneia o QR code da nota do mercado
(NFC-e), os itens entram na lista do que tem em casa, tu marca **"Tá pouco"**
(âmbar) e **"Acabou"** (vermelho), e a lista de compras se monta sozinha.
A família inteira usa a mesma lista, cada um no seu celular (Android e iPhone),
com ícone na tela inicial igual a um app.

É um site estático de arquivo único (`index.html`) + banco gratuito no Supabase.
Não precisa instalar nada, não tem build e não custa nada nos planos gratuitos.

## Como subir a tua própria cópia (com os teus dados)

### 1. Faz fork deste repositório

No GitHub, abre este repositório e clica em **Fork** (canto superior direito).
Isso cria uma cópia dele na tua conta, com o nome `despensa-de-casa`.

### 2. Cria um projeto gratuito no Supabase

1. Entra em [supabase.com](https://supabase.com) e cria uma conta (grátis).
2. Clica em **New project**, dá um nome (ex.: `despensa`), define uma senha
   de banco (guarda ela) e cria. Leva um minutinho pra ficar pronto.

### 3. Roda o `schema.sql` no teu projeto

1. No painel do teu projeto Supabase, abre **SQL Editor** (menu da esquerda).
2. Abre o arquivo [`schema.sql`](schema.sql) deste repositório, copia o
   conteúdo inteiro e cola no SQL Editor.
3. Clica em **Run**. Isso cria as tabelas e as funções do app.

As tabelas ficam com RLS ligado e **sem acesso direto**: ninguém lê nem
escreve nelas pela internet. Todo acesso passa por funções que exigem o
código da casa, que é guardado no banco só como hash (embaralhado).

### 4. Troca a URL e a chave do Supabase no `index.html`

1. No painel do Supabase, vai em **Settings → API** e copia:
   - **Project URL** (algo como `https://abcdefgh.supabase.co`)
   - **anon public** key (a chave longa marcada como `anon`/`public`)
2. No teu fork, abre o `index.html`, clica no lápis (editar) e procura o
   trecho marcado com **"TROQUE AQUI"**, bem no começo do script:

   ```js
   const SB_URL="https://SEU-PROJETO.supabase.co", SB_KEY="SUA-ANON-KEY";
   ```

3. Troca os dois valores pelos teus e clica em **Commit changes**.

> A anon key é pública por design, pode ficar no site sem problema.
> **Nunca** coloque a chave `service_role` no site: ela é secreta e
> ignora todas as proteções do banco.

### 5. Publica a função de leitura automática da nota

É ela que lê os itens direto do portal da SEFAZ quando tu escaneia o QR
(o navegador sozinho não consegue, o portal bloqueia por CORS).

1. No painel do teu projeto Supabase, abre **Edge Functions** (menu da esquerda).
2. Clica em **Deploy a new function** → **Via Editor**, dá o nome
   **`despensa-ler-nota`** (exatamente esse).
3. Apaga o código de exemplo, cola o conteúdo de
   [`supabase/functions/despensa-ler-nota/index.ts`](supabase/functions/despensa-ler-nota/index.ts)
   e clica em **Deploy function**.

Sem essa função o app continua funcionando, mas volta pro modo manual de
abrir a nota no portal, copiar o texto e colar de volta. A função só aceita
links dos domínios oficiais de consulta de NFC-e das SEFAZ estaduais.

### 6. Ativa o GitHub Pages

No teu fork: **Settings → Pages → Build and deployment →
Source: Deploy from a branch → Branch: `main` / (root) → Save**.

Em um ou dois minutos teu site fica no ar em:

```
https://SEU-USUARIO.github.io/despensa-de-casa/
```

### 7. Cria a tua casa e compartilha com a família

1. Abre o teu endereço, digita **teu nome** e toca em **"🏠 Criar minha casa"**.
2. O app gera um código tipo `casa-xxxxxx` e já entra na tua despensa vazia.
   **Guarda esse código** e manda pra tua família.
3. Cada pessoa abre o mesmo endereço, digita o **mesmo código** e o
   próprio nome, e todos veem a mesma lista, sincronizando em poucos segundos.
4. Pra virar ícone na tela inicial: no Android, menu ⋮ do Chrome →
   "Adicionar à tela inicial"; no iPhone, Compartilhar no Safari →
   "Adicionar à Tela de Início".

Quer uma segunda família usando o mesmo site? É só ela tocar em
"Criar minha casa" também: cada código é uma despensa separada e isolada.

## Como funciona

- **Escanear nota do mercado**: lê o QR code da NFC-e pela câmera, por foto
  da nota ou colando o link/texto da nota. Os itens são lidos automaticamente
  do portal da SEFAZ (via Edge Function) e entram somando com o que já tem,
  sem duplicar a mesma nota. Se a leitura automática falhar, o app te guia a
  abrir a nota no portal oficial, copiar o texto e colar de volta.
- **Despensa**: quantidade com −/+, "Tá pouco" em âmbar, "Acabou" em vermelho.
  Segurar um item por meio segundo seleciona vários pra excluir de uma vez.
- **Lista de compras**: o que acabou primeiro, o que tá pouco depois, com
  quantidade a comprar, copiar a lista, enviar no WhatsApp e "Comprei"
  devolvendo o item pra despensa.
- **Notas**: histórico das notas importadas.
- O código da casa aparece no topo da tela; tocar nele copia pra compartilhar.

## Estrutura

| Arquivo | O que é |
| --- | --- |
| `index.html` | O app inteiro (HTML, CSS e JS num arquivo só) |
| `schema.sql` | Tabelas e funções pra rodar no teu Supabase |
| `supabase/functions/despensa-ler-nota/index.ts` | Edge Function que lê a nota no portal da SEFAZ |

Feito com carinho pra não faltar leite em casa. 🥛
