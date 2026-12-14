import type { Language } from './types';

/** Site-only strings (not bundled in the app). The updated date drives sitemap lastmod and Article dates. */
export const SITE_UPDATED = '2026-11-07';
export const THEME_COLOR = { light: '#2b59c3', dark: '#15161a' };
export const siteStrings: Record<Language, {
  homeTitle: string; homeDescription: string; breadcrumb: string; home: string; guides: string; guidesTitle: string; guidesDescription: string; guidesH1: string; guidesIntro: string;
  relatedTools: string; relatedGuides: string; guideTools: string; moreGuides: string; updated: string; readGuide: string; allToolsHeading: string; allToolsIntro: string; guidesHomeHeading: string; guidesHomeIntro: string;
  openTool: string; openAppHome: string; ogAlt: string; orgName: string; webManifest: string; notFoundTitle: string; notFoundText: string; notFoundHome: string; locale: string; localeAlt: string; intlLocale: string;
}> = {
  pt: {
    homeTitle: 'Ferramentas PDF grátis: juntar, assinar, comprimir',
    homeDescription: 'Ferramentas PDF grátis no browser: juntar, dividir, assinar, comprimir, converter e ocultar dados. Os ficheiros ficam no teu dispositivo, sem conta nem envio.',
    breadcrumb: 'Caminho de navegação', home: 'Início', guides: 'Guias',
    guidesTitle: 'Guias de PDF: como assinar, juntar e comprimir',
    guidesDescription: 'Guias práticos em português para trabalhar com PDF: assinar no telemóvel, juntar ficheiros, reduzir o tamanho, ocultar o NIF e converter fotos HEIC.',
    guidesH1: 'Guias práticos de PDF',
    guidesIntro: 'Respostas passo a passo para as dúvidas mais comuns com PDF, escritas para quem tem de enviar documentos a uma imobiliária, a um portal ou a um serviço público. Todas as ferramentas referidas funcionam no teu browser, sem enviar os ficheiros.',
    relatedTools: 'Ferramentas relacionadas', relatedGuides: 'Guias relacionados', guideTools: 'Ferramentas usadas neste guia', moreGuides: 'Mais guias', updated: 'Atualizado em', readGuide: 'Ler o guia',
    allToolsHeading: 'Todas as ferramentas, explicadas', allToolsIntro: 'Uma página por ferramenta, com instruções, limites e perguntas frequentes.',
    guidesHomeHeading: 'Guias passo a passo', guidesHomeIntro: 'Como assinar, juntar, comprimir e proteger documentos sem instalar nada.',
    openTool: 'Abrir a ferramenta', openAppHome: 'Abrir a aplicação', ogAlt: 'Ferramentas PDF: edita PDFs no teu browser, sem enviar ficheiros',
    orgName: 'Ferramentas PDF', webManifest: '/site.webmanifest',
    notFoundTitle: 'Página não encontrada', notFoundText: 'Esta página não existe ou mudou de endereço. Volta ao início para encontrar a ferramenta que procuras.', notFoundHome: 'Ir para o início', locale: 'pt_PT', localeAlt: 'en_US', intlLocale: 'pt-PT',
  },
  en: {
    homeTitle: 'Free PDF tools: merge, sign, compress, no uploads',
    homeDescription: 'Free PDF tools in your browser: merge, split, sign, compress, convert and redact. Files stay on your device, with no account and no uploads to any server.',
    breadcrumb: 'Breadcrumb', home: 'Home', guides: 'Guides',
    guidesTitle: 'PDF guides: how to sign, merge and compress files',
    guidesDescription: 'Practical how-to guides for working with PDFs: sign on your phone, merge files, reduce the size, hide a tax ID and convert iPhone HEIC photos to PDF.',
    guidesH1: 'Practical PDF guides',
    guidesIntro: 'Step-by-step answers to the most common PDF questions, written for people who have to send documents to a landlord, a portal or a public office. Every tool mentioned runs in your browser, so your files are not uploaded.',
    relatedTools: 'Related tools', relatedGuides: 'Related guides', guideTools: 'Tools used in this guide', moreGuides: 'More guides', updated: 'Updated', readGuide: 'Read the guide',
    allToolsHeading: 'Every tool, explained', allToolsIntro: 'One page per tool, with instructions, limits and frequently asked questions.',
    guidesHomeHeading: 'Step-by-step guides', guidesHomeIntro: 'How to sign, merge, compress and protect documents without installing anything.',
    openTool: 'Open the tool', openAppHome: 'Open the app', ogAlt: 'PDF Toolbox: edit PDFs in your browser, with no file uploads',
    orgName: 'PDF Toolbox', webManifest: '/site.en.webmanifest',
    notFoundTitle: 'Page not found', notFoundText: 'This page does not exist or has moved. Go back to the home page to find the tool you need.', notFoundHome: 'Go to the home page', locale: 'en_US', localeAlt: 'pt_PT', intlLocale: 'en-GB',
  },
};
