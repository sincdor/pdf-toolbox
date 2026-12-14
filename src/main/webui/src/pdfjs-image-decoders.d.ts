declare module 'pdfjs-dist/image_decoders/pdf.image_decoders.mjs' {
  export class Jbig2Image {
    static setOptions(options: object): void;
    static instance: { decode(bytes: Uint8Array, width: number, height: number, globals: Uint8Array | null, options?: object): Promise<Uint8Array> };
  }
  export class JpxImage {
    static instance: { decode(bytes: Uint8Array, options: object): Promise<Uint8Array> };
  }
  export class JpegImage {
    constructor(options: object);
    width: number; height: number; numComponents: number;
    parse(bytes: Uint8Array): void;
    getData(options: { width: number; height: number; isSourcePDF?: boolean }): Uint8Array;
  }
}
