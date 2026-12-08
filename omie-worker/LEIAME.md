# Integração do formulário do site com o CRM da Omie

O formulário do site envia os dados para um **Cloudflare Worker** (`worker.js`).
O Worker guarda as chaves da Omie em segredo e cria, no CRM:

1. um **Contato** (`UpsertContato`, sem duplicar pelo e-mail);
2. uma **Oportunidade** (`IncluirOportunidade`) com origem "Site".

> Nunca coloque a App Key / App Secret da Omie no `index.html` ou em qualquer
> arquivo deste repositório: ele é público.

## Passo a passo

### 1. Na Omie
- Confirme que o plano tem **CRM** e acesso à **API**.
- No CRM, crie uma **Origem** chamada `Site` e confira se existe uma **Solução**
  adequada (ex.: `Serviços contábeis`).
- Em *developer.omie.com.br → Meus aplicativos*, copie a **App Key** e o **App Secret**.

### 2. No Cloudflare (plano gratuito)
1. Crie a conta em dash.cloudflare.com.
2. **Workers & Pages → Create → Create Worker** → nome `zelar-leads` → Deploy.
3. **Edit code**: apague o conteúdo, cole todo o `worker.js` e clique em **Deploy**.
4. **Settings → Variables and Secrets** → adicione:

| Nome | Tipo | Valor |
|---|---|---|
| `OMIE_APP_KEY` | Secret | App Key da Omie |
| `OMIE_APP_SECRET` | Secret | App Secret da Omie |
| `SETUP_TOKEN` | Secret | uma senha qualquer (ex.: frase longa) |
| `ALLOWED_ORIGINS` | Text | `https://zelarcontabilidade.com.br,https://www.zelarcontabilidade.com.br,https://marco40669-glitch.github.io` |

### 3. Descobrir os códigos internos da Omie
Abra no navegador:
`https://zelar-leads.SEU-USUARIO.workers.dev/config?token=SUA_SENHA`

A página mostra as origens, soluções e usuários (vendedores) com o `nCodigo` de cada um.
Adicione no Worker:

| Nome | Tipo | Valor |
|---|---|---|
| `OMIE_ORIGEM` | Text | `nCodigo` da origem "Site" |
| `OMIE_SOLUCAO` | Text | `nCodigo` da solução |
| `OMIE_VENDEDOR` | Text | opcional: `nCodigo` do vendedor responsável |

### 4. Ligar o site ao Worker
No `index.html`, troque:
```js
const LEAD_ENDPOINT = '';
```
por:
```js
const LEAD_ENDPOINT = 'https://zelar-leads.SEU-USUARIO.workers.dev/lead';
```
Enquanto estiver vazio, o formulário abre o WhatsApp com os dados preenchidos.

## Proteções incluídas
- Chaves da Omie só no Cloudflare (Secrets).
- Só aceita envios dos sites listados em `ALLOWED_ORIGINS`.
- Campo-armadilha anti-robô e bloqueio de envio instantâneo.
- Validação de nome, e-mail, WhatsApp e consentimento LGPD.
- Registro do consentimento nas observações da oportunidade.

## Documentação oficial
- API Omie – Contatos: https://app.omie.com.br/api/v1/crm/contatos/
- API Omie – Oportunidades: https://app.omie.com.br/api/v1/crm/oportunidades/
- Cloudflare Workers – Secrets: https://developers.cloudflare.com/workers/configuration/secrets/
