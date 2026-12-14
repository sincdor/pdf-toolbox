# Publicar na Vercel

O site público gera HTML para cada ferramenta e guia. Os links abrem o editor
numa segunda origem, com o idioma e o identificador da ferramenta. O editor
processa os documentos no dispositivo. A publicação estática dispensa a API Java.

## 1. Criar os projetos

Ligue o mesmo repositório GitHub a dois projetos Vercel. Escolha Node.js 22.x,
o preset **Other** para o editor e **Vite** para o site. Configure `main` como
branch de produção. Ative a exposição das variáveis de sistema da Vercel.

| Definição | Editor | Site público |
|---|---|---|
| Nome sugerido | pdf-toolbox-app | pdf-toolbox-site |
| Root Directory | Raiz do repositório | `src/main/webui` |
| Configuração | [vercel.ts](../vercel.ts) | [vercel.ts do site](../src/main/webui/vercel.ts) |
| DEPLOY_TARGET | `app` | `site` |
| Instalação | `npm ci` | `npm ci` |
| Compilação | `npm run build:app` | `npm run build:site` |
| Saída | `src/main/webui/dist` | `dist-site` |

Cada ficheiro de configuração declara os comandos e o diretório de saída.
Mantenha os dois projetos ativos em cada branch para que as pré-visualizações
sejam atualizadas em conjunto. Não configure um redirecionamento global para
`index.html`. O editor abre em `/?tool=merge&lang=pt` e o site tem páginas
estáticas como `/juntar-pdf/`, além de `404.html`.

## 2. Definir variáveis no painel dos dois projetos

- Em **Production e Preview**, configure `DEPLOY_TARGET` conforme a tabela e `VITE_ADS_ENABLED=false`.
- Em **Production**, configure nos dois projetos os mesmos valores de `VITE_SITE_URL`
  e `VITE_APP_ORIGIN`. Use os domínios atribuídos pela plataforma ou domínios próprios,
  por exemplo `https://www.example.com` e `https://app.example.com`.
- Use origens HTTPS distintas sem caminho, parâmetros, fragmento ou barra final.
  Nunca defina `VITE_LOCAL_PREVIEW` na Vercel. Mantenha segredos fora das variáveis `VITE_*`.
- Se os domínios só forem conhecidos após a criação dos projetos, atualize as variáveis
  e volte a compilar ambos antes de divulgar os endereços.

## 3. Associar as pré-visualizações

1. Obtenha o Project ID de cada projeto nas definições da Vercel.
2. Em cada `vercel.ts`, substitua o array vazio de `relatedProjects` pelo ID do
   **outro** projeto, por exemplo `relatedProjects: ['prj_exemplo']`. Os IDs são
   identificadores de configuração, não tokens. Guarde esta alteração no repositório.
3. Envie uma branch de teste para o GitHub. A integração Git fornece o alias da
   branch em `VERCEL_BRANCH_URL` e o alias do projeto associado em
   `VERCEL_RELATED_PROJECTS`. Aguarde a conclusão dos dois builds.
4. Sem [Related Projects](https://vercel.com/docs/monorepos#related-projects), configure
   explicitamente `PREVIEW_SITE_URL` e `PREVIEW_APP_ORIGIN` nos dois projetos para a
   branch em causa. Use os endereços HTTPS dessa branch. Sem associação nem valores
   explícitos o build de preview falha para evitar utilizar os endereços de produção.

## 4. Validar e publicar

- Abra `/juntar-pdf/` e `/en/merge-pdf/` no site. Confirme que cada botão abre o
  editor da mesma branch, com a ferramenta e o idioma corretos.
- Confirme que o editor e os previews devolvem `X-Robots-Tag: noindex, nofollow`.
  Valide a CSP, `/robots.txt`, `/sitemap.xml` e uma página inexistente com estado 404.
- Verifique que os recursos versionados em `/assets/` têm cache de um ano e que
  HTML, `/sw.js`, OCR e modelos sem hash no URL exigem revalidação. Confirme que
  os ficheiros WASM são servidos como `application/wasm`.
- Teste a câmara, a importação e a exportação com um documento de exemplo.
  Valide a instalação da PWA, o funcionamento offline após a primeira visita e
  a atualização do service worker após nova publicação. O editor deve controlar
  a raiz da sua própria origem.
- Após validar o preview e o workflow do GitHub, integre a branch em `main`.
  Confirme os dois deployments de produção. Se ocorrer uma regressão, reponha
  os dois deployments anteriores correspondentes à mesma revisão e reverta a
  alteração no Git antes da publicação seguinte.

A [configuração programática da Vercel](https://vercel.com/docs/project-configuration/vercel-ts)
e os ficheiros `_headers` usam as mesmas políticas de segurança. Outros fornecedores
podem exigir a configuração manual destas regras.
