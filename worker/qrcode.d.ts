declare module 'qrcode' {
  interface QRCodeToStringOptions {
    type?: 'svg' | 'terminal' | 'utf8';
    width?: number;
    margin?: number;
    color?: {
      dark?: string;
      light?: string;
    };
  }
  interface QRCodeMatrix {
    size: number;
    get(row: number, col: number): number;
  }
  const QRCode: {
    toString(text: string, options?: QRCodeToStringOptions): Promise<string>;
    create(
      text: string,
      options?: { errorCorrectionLevel?: 'L' | 'M' | 'Q' | 'H' },
    ): { modules: QRCodeMatrix };
  };
  export default QRCode;
}
