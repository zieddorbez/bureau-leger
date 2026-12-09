import { Controller, Get, HttpException } from '@nestjs/common';
import { access, constants, mkdir } from 'node:fs/promises';
import { Public } from './contexte';
import { PrismaSysteme } from './prisma.service';
import { dossierStockage } from './stockage';

const DEMARRE = new Date();

/** Sonde de santé (conteneur, supervision) : base joignable et stockage inscriptible. Non exposée sur Internet. */
@Controller('sante')
export class SanteController {
  constructor(private readonly sys: PrismaSysteme) {}

  @Public() @Get()
  async sante() {
    const verif = async (f: () => Promise<unknown>) => { try { await f(); return 'ok'; } catch (e) { return `échec : ${(e as Error).message.split('\n')[0]}`; } };
    const base = await verif(() => this.sys.$queryRaw`SELECT 1`);
    const stockage = await verif(async () => { await mkdir(dossierStockage(), { recursive: true }); await access(dossierStockage(), constants.W_OK); });
    const r = { statut: base === 'ok' && stockage === 'ok' ? 'ok' : 'degrade', base, stockage, demarreLe: DEMARRE.toISOString(), version: process.env.VERSION_APPLICATION ?? 'dev' };
    if (r.statut !== 'ok') throw new HttpException(r, 503);
    return r;
  }
}
