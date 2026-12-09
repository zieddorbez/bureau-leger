import { Controller, Get, Param, ParseUUIDPipe, Res } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { createHash } from 'crypto';
import { mkdir, readFile, writeFile } from 'fs/promises';
import { join } from 'path';
import { PrismaService } from './prisma.service';
import { Ctx, type Contexte } from './contexte';

export const dossierStockage = () => process.env.STOCKAGE_DIR ?? join(process.cwd(), 'stockage');

/**
 * Stocke un fichier (adressé par son empreinte SHA-256) et crée la ligne Document.
 * L'empreinte sert de preuve d'intégrité : un document produit ou reçu n'est jamais réécrit.
 */
export async function stockerDocument(
  db: Prisma.TransactionClient,
  o: { agenceId: string; categorie: string; prefixe: string; extension: string; mime: string; contenu: Buffer | string },
) {
  const buf = typeof o.contenu === 'string' ? Buffer.from(o.contenu, 'utf8') : o.contenu;
  const sha256 = createHash('sha256').update(buf).digest('hex');
  await mkdir(join(dossierStockage(), o.agenceId), { recursive: true });
  const cle = `${o.agenceId}/${o.prefixe}-${sha256.slice(0, 16)}.${o.extension}`;
  await writeFile(join(dossierStockage(), cle), buf);
  return db.document.upsert({
    where: { cleStockage: cle },
    create: { agenceId: o.agenceId, categorie: o.categorie, cleStockage: cle, sha256, mime: o.mime, taille: buf.length },
    update: {},
  });
}

@Controller('documents')
export class DocumentsController {
  constructor(private readonly prisma: PrismaService) {}

  @Get(':id')
  async lire(@Ctx() c: Contexte, @Param('id', ParseUUIDPipe) id: string, @Res() res: any) {
    const doc = await this.prisma.document.findFirstOrThrow({ where: { id, agenceId: c.agenceId } });
    const contenu = await readFile(join(dossierStockage(), doc.cleStockage));
    const type = doc.mime.startsWith('text/') ? `${doc.mime}; charset=utf-8` : doc.mime;
    res.status(200).type(type).setHeader('x-sha256', doc.sha256);
    res.send(contenu);
  }
}
