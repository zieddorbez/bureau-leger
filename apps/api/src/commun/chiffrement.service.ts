import { Injectable } from '@nestjs/common';
import { createCipheriv, createDecipheriv, createHmac, randomBytes } from 'crypto';

/**
 * Chiffrement colonne (AES-256-GCM) des données sensibles : n° CIN, données de santé.
 * Recherche par empreinte HMAC-SHA256 (cinHmac) sans jamais déchiffrer en masse.
 * MVP : clés en variables d'environnement. Production : clés d'enveloppe issues d'un KMS hébergé en Tunisie.
 */
@Injectable()
export class ChiffrementService {
  private readonly cle: Buffer;
  private readonly cleHmac: Buffer;

  constructor() {
    this.cle = Buffer.from(process.env.CLE_CHIFFREMENT_HEX ?? '', 'hex');
    this.cleHmac = Buffer.from(process.env.CLE_HMAC_HEX ?? '', 'hex');
    if (this.cle.length !== 32 || this.cleHmac.length !== 32) {
      throw new Error('CLE_CHIFFREMENT_HEX et CLE_HMAC_HEX doivent contenir 32 octets en hexadécimal');
    }
  }

  chiffrer(clair: string): Buffer {
    const iv = randomBytes(12);
    const c = createCipheriv('aes-256-gcm', this.cle, iv);
    const corps = Buffer.concat([c.update(clair, 'utf8'), c.final()]);
    return Buffer.concat([iv, c.getAuthTag(), corps]);
  }

  dechiffrer(blob: Uint8Array): string {
    const b = Buffer.from(blob);
    const d = createDecipheriv('aes-256-gcm', this.cle, b.subarray(0, 12));
    d.setAuthTag(b.subarray(12, 28));
    return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString('utf8');
  }

  empreinte(valeur: string): string {
    return createHmac('sha256', this.cleHmac).update(valeur.trim().toUpperCase()).digest('hex');
  }

  static masquer(v: string): string {
    return v.length <= 3 ? '***' : '*'.repeat(v.length - 3) + v.slice(-3);
  }
}
