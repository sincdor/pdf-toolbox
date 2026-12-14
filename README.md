# Ferramentas PDF

Aplicação em português e inglês para trabalhar com PDFs no browser. Permite juntar e dividir documentos, reorganizar páginas, preencher formulários, adicionar assinaturas manuscritas, ocultar dados, comprimir ficheiros e processá-los em lote. Inclui também OCR, tradução local e conversão para imagens, Word e Excel.

A aplicação processa os documentos no dispositivo e exporta um novo ficheiro. Os originais ficam intactos. Uma assinatura desenhada é uma marca visual, sem certificação digital. Num dispositivo partilhado, tenha em conta que os dados guardados no browser, como assinaturas, podem persistir entre sessões.

## Arranque rápido

Use Node.js 22.23.1 e npm. Na raiz do repositório, execute

```sh
npm ci
npm run dev
```

A instalação na raiz instala também as dependências em `src/main/webui` a partir
do respetivo lockfile. Abra o [site público](http://localhost:10092) ou o
[editor](http://localhost:10091). Os dois servidores atualizam a página à medida
que edita o código. Termine ambos com Ctrl+C. Não precisa de configurar variáveis
de ambiente, Java ou Docker para este fluxo.

| Na raiz | Resultado |
|---|---|
| `npm run dev` | Site e editor em desenvolvimento |
| `npm run dev:app` | Apenas o editor na porta 10091 |
| `npm run dev:site` | Apenas o site na porta 10092 |
| `npm run preview` | Compila e serve o [editor](http://localhost:10191) e o [site](http://localhost:10192) com cabeçalhos e PWA |
| `npm run build` | Compila ambos para as origens HTTPS configuradas |
| `npm run build:app` / `npm run build:site` | Compila apenas o componente indicado |
| `npm run typecheck` | Verifica os tipos TypeScript |
| `npm test` | Executa os testes unitários do frontend |
| `npm run browser:install` | Instala o Chromium headless compatível com o Playwright |
| `npm run test:e2e` | Compila e executa a suite de browser |
| `npm run verify` | Verifica tipos, compila com origens de exemplo e executa os testes unitários |
| `npm run verify:full` | Executa também a instalação do browser e a suite completa de browser |

Para testar offline, execute `npm run preview`, abra o editor e aguarde a instalação
do service worker. Recarregue a página, desligue a rede nas ferramentas de programador
e volte a abrir o editor. Use primeiro o OCR e descarregue os pacotes de tradução
pretendidos com ligação à rede. O modo de desenvolvimento desativa o service worker.
A pré-visualização tem armazenamento próprio e grava a compilação em `.preview/`.

## Verificação e integração contínua

Execute `npm run verify` antes de abrir um pedido de integração. Para testes de browser
isolados, use `npm run browser:install` seguido de `npm run test:e2e`. Pode indicar um
Chromium existente em `CHROME_PATH`. Para regenerar as duas imagens de partilha do site,
execute `npm --prefix src/main/webui run build:og`. Este comando substitui os PNG originais.

O [workflow de verificação](.github/workflows/verify.yml) testa o frontend, o backend,
os fluxos principais no browser, segredos no histórico e alterações que afetam a imagem
Docker. Corre nos pedidos de integração e em `main`. Use a execução manual antes de
uma versão estável. As etiquetas `v*` também executam a suite completa.
Configure os testes obrigatórios na proteção de `main` antes de permitir integrações automáticas.

## Publicação

Consulte o [guia de publicação na Vercel](docs/VERCEL.md) para configurar os dois projetos,
as pré-visualizações por branch e a publicação de `main`. Para outro alojamento estático,
configure duas origens HTTPS distintas, sem caminhos nem barras finais, e compile na raiz.

```sh
export VITE_SITE_URL=https://www.example.com
export VITE_APP_ORIGIN=https://app.example.com
npm run build
```

Em alternativa, copie [o exemplo](src/main/webui/.env.example) para
`src/main/webui/.env.production.local` e substitua os domínios. As variáveis `VITE_*`
são públicas. Nunca inclua segredos. Publique `src/main/webui/dist/` na origem do
editor e `src/main/webui/dist-site/` na origem do site. Aplique os cabeçalhos de cada
ficheiro `_headers` no alojamento. Execute a compilação de produção depois dos testes,
pois a verificação e os testes de browser substituem estes diretórios.

Antes de reutilizar um domínio, leia as [precauções sobre dados locais](src/main/webui/docs/P2-DEPLOYMENT.md).

## Experimentar com Docker

Com Docker e o plugin Compose, execute na raiz do projeto:

```sh
docker compose up -d --build
```

Abra [a aplicação](http://localhost:10090). Para parar, execute `docker compose down`.
O contentor serve a aplicação e a API. O site público é separado. A variável
`PDF_TOOLBOX_PORT` muda a porta publicada no anfitrião, mas as origens configuradas no
[Dockerfile](Dockerfile) continuam a usar as portas locais 10090 e 10092.

## Backend opcional

Com JDK 21, execute `./mvnw quarkus:dev` na raiz e abra http://localhost:10090.
O Quinoa instala o Node.js e gere o Vite na porta 10091. Execute `./mvnw test`
para testar o backend. No Windows use `mvnw.cmd`. O endpoint `GET /api/capabilities`
devolve a versão e a lista de ferramentas do servidor, atualmente vazia.

## Resolução de problemas

- **Porta ocupada** — termine o servidor anterior. Quarkus e `npm run dev` usam a mesma porta do Vite.
- **Origem inválida** — para testes locais use `npm run preview`. Para publicação confirme ambos os endereços HTTPS.
- **Chromium indisponível** — repita `npm run browser:install` após atualizar o Playwright. Em Linux, instale também as bibliotecas do sistema indicadas pelo Playwright.
- **Dados ausentes ao trocar de porta ou domínio** — volte à origem anterior para recuperar os dados. O armazenamento do browser é separado por origem.

## Estrutura

- [Backend Quarkus](src/main/java/com/apedro/pdftoolbox/) e [configuração do Quinoa](src/main/resources/application.properties).
- [Componentes React](src/main/webui/src/components/) para organizar páginas, editar e exportar.
- [Biblioteca TypeScript](src/main/webui/src/lib/) com o modelo de páginas em `workspace.ts`, o histórico em `history.ts` e a geração de PDFs em `build.ts`.
- [Site público](src/main/webui/site/) com páginas de ferramentas e guias.
- [Levantamento inicial de requisitos](docs/REQUISITOS.md), um registo histórico que inclui propostas e estados anteriores à implementação atual.

## Licença

O código original do projeto está disponível sob a [licença MIT](LICENSE).
As dependências, os modelos de tradução e os restantes materiais de terceiros
mantêm as respetivas licenças.
