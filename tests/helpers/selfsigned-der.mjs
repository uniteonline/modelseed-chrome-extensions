/**
 * Zero-dependency X.509 v3 self-signed certificate generator using Node built-in `node:crypto`.
 * Used exclusively by local HTTPS test fixtures so headless Chromium trusts mock domains
 * via `--ignore-certificate-errors-spki-list=<pin>` without touching OS cert stores.
 */
import { createHash, createSign, generateKeyPairSync, randomBytes, X509Certificate } from 'node:crypto';

function derLen(len) {
  if (len < 0x80) return Buffer.from([len]);
  const bytes = [];
  let n = len;
  while (n > 0) {
    bytes.unshift(n & 0xff);
    n >>= 8;
  }
  return Buffer.from([0x80 | bytes.length, ...bytes]);
}

function derTag(tag, content) {
  const buf = Buffer.isBuffer(content) ? content : Buffer.concat(content);
  return Buffer.concat([Buffer.from([tag]), derLen(buf.length), buf]);
}

const derSeq = (items) => derTag(0x30, items);
const derSet = (items) => derTag(0x31, items);
const derInt = (buf) => {
  let b = Buffer.isBuffer(buf) ? buf : Buffer.from(buf);
  while (b.length > 1 && b[0] === 0 && (b[1] & 0x80) === 0) b = b.subarray(1);
  if (b[0] & 0x80) b = Buffer.concat([Buffer.from([0x00]), b]);
  return derTag(0x02, b);
};
const derBitString = (buf) => derTag(0x03, Buffer.concat([Buffer.from([0x00]), buf]));
const derOctetString = (buf) => derTag(0x04, buf);
const derNull = () => Buffer.from([0x05, 0x00]);
const derUtf8 = (str) => derTag(0x0c, Buffer.from(str, 'utf8'));
const derUtcTime = (date) => {
  const pad = (n) => String(n).padStart(2, '0');
  const s =
    pad(date.getUTCFullYear() % 100) +
    pad(date.getUTCMonth() + 1) +
    pad(date.getUTCDate()) +
    pad(date.getUTCHours()) +
    pad(date.getUTCMinutes()) +
    pad(date.getUTCSeconds()) +
    'Z';
  return derTag(0x17, Buffer.from(s, 'ascii'));
};

function derOid(dotStr) {
  const parts = dotStr.split('.').map(Number);
  const out = [parts[0] * 40 + parts[1]];
  for (let i = 2; i < parts.length; i++) {
    let v = parts[i];
    const enc = [v & 0x7f];
    v >>= 7;
    while (v > 0) {
      enc.unshift(0x80 | (v & 0x7f));
      v >>= 7;
    }
    out.push(...enc);
  }
  return derTag(0x06, Buffer.from(out));
}

function derName(cn) {
  return derSeq([
    derSet([
      derSeq([derOid('2.5.4.3'), derUtf8(cn)]),
    ]),
  ]);
}

function derSanExtension(dnsNames) {
  const names = dnsNames.map((host) => derTag(0x82, Buffer.from(host, 'ascii')));
  return derSeq([
    derOid('2.5.29.17'), // subjectAltName
    derOctetString(derSeq(names)),
  ]);
}

function toPem(der, label) {
  const b64 = der.toString('base64').match(/.{1,64}/g).join('\n');
  return `-----BEGIN ${label}-----\n${b64}\n-----END ${label}-----\n`;
}

export function generateSelfSignedCert(dnsNames = ['localhost']) {
  const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const spkiDer = publicKey.export({ type: 'spki', format: 'der' });
  const keyPem = privateKey.export({ type: 'pkcs8', format: 'pem' });

  const serial = randomBytes(12);
  serial[0] &= 0x7f;
  if (serial[0] === 0) serial[0] = 1;

  const notBefore = new Date(Date.now() - 60 * 60 * 1000);
  const notAfter = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
  const sha256WithRsa = derSeq([derOid('1.2.840.113549.1.1.11'), derNull()]);
  const cn = dnsNames[0] || 'localhost';

  const tbs = derSeq([
    derTag(0xa0, derInt(Buffer.from([0x02]))), // v3
    derInt(serial),
    sha256WithRsa,
    derName(cn),
    derSeq([derUtcTime(notBefore), derUtcTime(notAfter)]),
    derName(cn),
    spkiDer,
    derTag(0xa3, derSeq([derSanExtension(dnsNames)])),
  ]);

  const signer = createSign('RSA-SHA256');
  signer.update(tbs);
  const signature = signer.sign(privateKey);

  const certDer = derSeq([tbs, sha256WithRsa, derBitString(signature)]);
  const certPem = toPem(certDer, 'CERTIFICATE');

  // Verify via Node's OpenSSL X509 parser and compute SPKI SHA-256 pin for Chrome
  const parsed = new X509Certificate(certPem);
  const pin = createHash('sha256')
    .update(parsed.publicKey.export({ type: 'spki', format: 'der' }))
    .digest('base64');

  return { certPem, keyPem, spkiPinBase64: pin };
}
