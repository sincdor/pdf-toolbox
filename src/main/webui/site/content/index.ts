import type { GuideContent, Language, ToolPageContent } from '../types';
import { toolsAPt } from './tools-a.pt'; import { toolsAEn } from './tools-a.en';
import { toolsBPt } from './tools-b.pt'; import { toolsBEn } from './tools-b.en';
import { toolsCPt } from './tools-c.pt'; import { toolsCEn } from './tools-c.en';
import { toolsDPt } from './tools-d.pt'; import { toolsDEn } from './tools-d.en';
import { toolsEPt } from './tools-e.pt'; import { toolsEEn } from './tools-e.en';
import { guidesPt } from './guides.pt'; import { guidesEn } from './guides.en';

/** Canonical order of the tool landing pages (identical for both languages). */
export const toolOrder = ['organize', 'sign', 'merge', 'compress', 'split', 'redact', 'idcopy', 'images', 'ocr', 'batch', 'heic', 'translate', 'jpg2pdf', 'word', 'excel', 'protect', 'unlock', 'rotate', 'removepages', 'pagenumbers', 'watermark', 'fillform', 'compare', 'extractimages', 'pdftotext', 'crop', 'personaldata', 'formcreator', 'bookmarks', 'verifysig', 'edittext'] as const;
export const guideOrder = ['g-sign-phone', 'g-merge', 'g-shrink', 'g-hide-nif', 'g-idcopy', 'g-heic'] as const;
const sortBy = <T extends { id: string }>(items: T[], order: readonly string[]) => [...items].sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));
export const toolContent: Record<Language, ToolPageContent[]> = {
  pt: sortBy([...toolsAPt, ...toolsBPt, ...toolsCPt, ...toolsDPt, ...toolsEPt], toolOrder),
  en: sortBy([...toolsAEn, ...toolsBEn, ...toolsCEn, ...toolsDEn, ...toolsEEn], toolOrder),
};
export const guideContent: Record<Language, GuideContent[]> = { pt: sortBy(guidesPt, guideOrder), en: sortBy(guidesEn, guideOrder) };
