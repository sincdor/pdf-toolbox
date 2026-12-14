import type { PDFDocumentProxy } from 'pdfjs-dist';

export type Box = [number, number, number, number];

export interface PageInfo {
  /** área visível da página em coordenadas PDF (cropBox ∩ mediaBox) */
  view: Box;
  /** rotação original definida no PDF */
  rotate: number;
  /** /UserUnit da página (1 = ausente): o pdf.js multiplica o tamanho por este fator */
  userUnit?: number;
}

export type FormValue = string | boolean;

/** Campo de formulário (AcroForm) de uma página de origem: estático, vem do PDF. Um widget por descritor. */
export interface FormField {
  /** nome completo do campo (igual no pdf.js e no pdf-lib) */
  name: string;
  type: 'text' | 'checkbox' | 'radio' | 'choice';
  /** retângulo do widget em coordenadas PDF (página sem rotação) */
  rect: Box;
  /** valor que o PDF traz: texto, estado do visto, valor do rádio escolhido ou texto da opção */
  value: FormValue;
  readOnly: boolean;
  multiLine?: boolean;
  maxLen?: number;
  /** rádio: valor deste botão */
  buttonValue?: string;
  /** escolha: textos das opções (o valor guardado é sempre o texto) */
  options?: string[];
  combo?: boolean;
}

/** Ficheiro carregado. Nunca é alterado: o documento final é sempre gerado de novo. */
export interface Source {
  id: string;
  name: string;
  bytes: Uint8Array;
  pdf: PDFDocumentProxy | null;
  destroy?: () => Promise<void>;
  pages: PageInfo[];
  color: string;
  originalSize?: number;
  /** SHA-256 of the original image before conversion. */
  originalFingerprint?: string;
  /** A origem foi encriptada; a exportação usa imagem. */
  encrypted?: boolean;
  /** campos de formulário por página (índice da página de origem); ausente = sem campos */
  fields?: FormField[][];
  /** Bookmarks read from the original PDF (page indices of this source). */
  outline?: import('./outlineTree').SourceOutlineItem[];
}

export type SourcePage = { id: string; src: string; index: number; rot: number; crop?: import('./pageLayout').PageRect; fitA4?: boolean };
export type BlankPage = { id: string; src: null; w: number; h: number; rot: number; crop?: import('./pageLayout').PageRect; fitA4?: boolean };
/** Página do documento de trabalho. `rot` é a rotação extra aplicada pelo utilizador. */
export type PageRef = SourcePage | BlankPage;

export type InkColor = 'blue' | 'black' | 'navy' | 'gel';

export interface InkStyle {
  color: InkColor;
  pressure: number;
  variation: number;
  tilt: number;
}

export type PlacementKind = 'signature' | 'text' | 'check' | 'cross' | 'stamp' | 'redact' | 'whiteout';
export type StampColor = 'red' | 'blue' | 'green';
export type TextStyle = 'typed' | 'hand';

/** Marca colocada numa página (assinatura, texto, ✓, ✗, carimbo ou retângulo de ocultação/corretor). Coordenadas em pontos, no espaço da página tal como é mostrada (já rodada). */
export interface Placement extends InkStyle {
  id: string;
  pageId: string;
  /** ausente = assinatura (dados antigos) */
  kind?: PlacementKind;
  /** só para assinaturas; vazio nas outras marcas */
  sigId: string;
  /** só para `kind: 'text'` */
  text?: string;
  style?: TextStyle;
  /** só para `kind: 'stamp'` */
  stampText?: string;
  stampColor?: StampColor;
  /** tamanho da letra em pontos */
  fontSize?: number;
  x: number;
  y: number;
  w: number;
  h: number;
  /** variação natural da inclinação */
  jitter: number;
  seed: number;
  /** rotação acumulada por rodar a página depois de assinar */
  rot: number;
}

export interface OutputMetadata {
  title: string; author: string; subject: string; keywords: string;
  strip: boolean; producer: boolean;
}

export interface ContentEdit { formPath?: number[]; signedConfirmed?: boolean; pageId: string; originalText: string; start: number; original: number[]; font: string; fontChars?: string[]; fontWidths?: number[]; originalAdvance: number; visibleAdvance?: number; replacementAdvance: number; charSpacing: number; wordSpacing: number; fontSize: number; originalWidth: number; text: string; bytes: number[] }

export interface Doc {
  contentEdits?: ContentEdit[];
  pages: PageRef[];
  outputMeta?: OutputMetadata;
  placements: Placement[];
  newFields?: import('./createForms').NewFormField[];
  /** Export created fields as static page content instead of fillable widgets. */
  flattenNewFields?: boolean;
  /** Editable bookmarks referencing page ids; absent = bookmarks of the loaded files are kept. */
  outline?: import('./outlineTree').OutlineNode[];
  /** valores preenchidos nos formulários: origem → nome do campo → valor. Ausente = vazio. */
  formValues?: Record<string, Record<string, FormValue>>;
  /** numeração e marca d'água aplicadas na exportação. Ausente = nada. */
  decorations?: Decorations;
  /** Origens onde já se criou uma ocultação. Fica mesmo que a ocultação ou a página sejam apagadas (só desfazer a retira). */
  sensitiveSources?: string[];
}

export type NumberPosition = 'bottom-center' | 'bottom-right' | 'bottom-left' | 'top-center' | 'top-right' | 'top-left';
export type NumberFormat = 'n' | 'n-of-total' | 'page-n' | 'page-n-of-total';

export interface PageNumbers {
  enabled: boolean;
  position: NumberPosition;
  format: NumberFormat;
  startAt: number;
  skipFirst: boolean;
  fontSize: number;
}

export interface Watermark {
  enabled: boolean;
  text: string;
  /** 0..1 */
  opacity: number;
  /** graus, sentido contrário ao dos ponteiros do relógio, como se vê na página */
  angle: number;
  fontSize: number;
  /** #rrggbb */
  color: string;
}

export interface Decorations {
  pageNumbers?: PageNumbers;
  watermark?: Watermark;
}

export type Sources = Map<string, Source>;
