import { pt, en } from '../i18n/messages';
import { matchesTool } from './toolSearch';

export type ToolAction = 'translate' | 'heic' | 'organize' | 'batch' | 'merge' | 'sign' | 'redact' | 'split' | 'compress' | 'images' | 'ocr' | 'crop' | 'rename' | 'text' | 'tables' | 'embeddedImages' | 'receipts' | 'personalData' | 'idcopy' | 'decorations' | 'properties' | 'compare' | 'export';
/** The action is stable across languages; labels and descriptions come from the translated feature UI. */
export function toolRegistry(lang: 'pt' | 'en') {
  const t = lang === 'pt' ? pt : en;
  return [
    { action: 'organize', category: 0, name: t.catalog.items[0].name, detail: t.catalog.items[0].detail, aliases: t.catalog.items[0].aliases },
    { action: 'batch', category: 6, name: t.batch.title, detail: t.batch.description, aliases: 'batch lote recipes receitas' },
    { action: 'merge', category: 0, name: t.site.tools[2].name, detail: t.site.tools[2].intro, aliases: 'juntar unir combinar merge combine join' },
    { action: 'split', category: 0, name: t.organize.split, detail: t.organize.splitTitle, aliases: 'dividir split extract pages' },
    { action: 'crop', category: 0, name: t.crop.title, detail: '', aliases: 'crop recortar cortar' },
    { action: 'sign', category: 1, name: t.catalog.items[1].name, detail: t.catalog.items[1].detail, aliases: t.catalog.items[1].aliases },
    { action: 'redact', category: 4, name: t.sign.tools.redact, detail: '', aliases: 'redact ocultar proteger' },
    { action: 'export', category: 4, name: t.catalog.protection, detail: '', aliases: t.catalog.items[4].aliases },
    { action: 'compress', category: 3, name: t.catalog.items[3].name, detail: t.catalog.items[3].detail, aliases: t.catalog.items[3].aliases },
    { action: 'ocr', category: 5, name: t.ocr.title, detail: t.ocr.description, aliases: t.catalog.items[5].aliases },
    { action: 'heic', category: 2, name: t.heif.title, detail: t.heif.description, aliases: 'heic heif image imagem converter convert' },
    { action: 'images', category: 2, name: t.organize.imagesTitle, detail: '', aliases: 'convert extract images converter extrair imagens' },
    { action: 'translate', category: 2, name: t.translateDocument.title, detail: t.translateDocument.description, aliases: 'translate translation traduzir tradução' },
    { action: 'text', category: 2, name: t.textConversion.title, detail: t.textConversion.description, aliases: 'convert extract text converter extrair texto word' },
    { action: 'tables', category: 2, name: t.tableConversion.title, detail: t.tableConversion.description, aliases: 'convert extract tables excel csv converter extrair tabelas' },
    { action: 'embeddedImages', category: 2, name: t.embeddedImages.title, detail: t.embeddedImages.intro, aliases: 'extract images extrair imagens' },
    { action: 'rename', category: 6, name: t.smartRename.title, detail: t.smartRename.description, aliases: 'rename renomear nomes' },
    { action: 'receipts', category: 6, name: t.receipts.title, detail: t.receipts.description, aliases: 'receipts invoices recibos faturas' },
    { action: 'personalData', category: 4, name: t.personalData.title, detail: t.personalData.description, aliases: 'personal data pii privacy nif niss iban redact dados pessoais privacidade ocultar anonimizar' },
    { action: 'idcopy', category: 6, name: t.idCopy.title, detail: t.idCopy.privacy, aliases: 'identity identification id copy identificação copia' },
    { action: 'decorations', category: 1, name: t.organize.decorations, detail: t.organize.decorationsTitle, aliases: 'watermark page numbers marca agua numeração' },
    { action: 'properties', category: 6, name: t.properties.title, detail: '', aliases: 'metadata propriedades metadados' },
    { action: 'compare', category: 6, name: t.compare.title, detail: '', aliases: 'compare comparar' },
  ] satisfies { action: ToolAction; category: number; name: string; detail: string; aliases: string }[];
}
export function searchTools(query: string, lang: 'pt' | 'en') {
  const current = toolRegistry(lang), other = toolRegistry(lang === 'pt' ? 'en' : 'pt');
  const categories = (lang === 'pt' ? pt : en).catalog.categories;
  return current.filter((item, i) => matchesTool(query, item.name, item.detail, item.aliases, categories[item.category], other[i].name, other[i].detail, other[i].aliases));
}
