import * as pdfjs from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

/**
 * Worker criado logo ao abrir a página (e partilhado por todos os documentos), para que, depois de carregada,
 * a aplicação funcione sem internet: nada mais é descarregado.
 */
export const sharedWorker = typeof window !== 'undefined' ? new pdfjs.PDFWorker({ verbosity: 0 }) : undefined;

export { pdfjs };
