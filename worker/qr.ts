import QRCode from 'qrcode';

export async function generateQrDataUrl(
  text: string,
  dark = '#2C2926',
  light = '#FAF8F5',
): Promise<string> {
  const svg = await QRCode.toString(text, {
    type: 'svg',
    width: 280,
    margin: 2,
    color: { dark, light },
  });
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}
