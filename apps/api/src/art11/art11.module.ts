import { Body, Controller, Get, Header, Module, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { z } from 'zod';
import { Art11Service } from './art11.service';
import { Ctx, Roles, type Contexte } from '../commun/contexte';
import { aujourdhuiTunis } from '../commun/dates';
import { zDate } from '../commun/zod';
import { PrismaService } from '../commun/prisma.service';

const zEnvoi = z.object({
  numeroEnvoi: z.string().regex(/^[A-Z]{2}\d{9}[A-Z]{2}$/, 'N° de recommandé au format La Poste (ex. RR123456789TN)'),
  dateEnvoi: zDate,
});

@Controller('art11')
export class Art11Controller {
  constructor(private readonly s: Art11Service, private readonly prisma: PrismaService) {}

  @Get('dossiers')
  lister(@Ctx() c: Contexte, @Query('etat') etat?: string, @Query('date') date?: string) {
    return this.s.lister(c.agenceId, date ?? aujourdhuiTunis(), etat);
  }

  @Get('dossiers/:id')
  detail(@Ctx() c: Contexte, @Param('id', ParseUUIDPipe) id: string, @Query('date') date?: string) {
    return this.s.detail(c.agenceId, id, date ?? aujourdhuiTunis());
  }

  @Post('dossiers/:id/lettre')
  async lettre(@Ctx() c: Contexte, @Param('id', ParseUUIDPipe) id: string, @Body() b: unknown) {
    const { langue, date } = z.object({ langue: z.enum(['FR', 'AR']).default('FR'), date: zDate.optional() }).parse(b ?? {});
    return this.s.genererLettre(c.agenceId, id, langue, date ?? aujourdhuiTunis());
  }

  @Get('documents/:id')
  @Header('Content-Type', 'text/html; charset=utf-8')
  async document(@Ctx() c: Contexte, @Param('id', ParseUUIDPipe) id: string) {
    const doc = await this.prisma.document.findFirstOrThrow({ where: { id, agenceId: c.agenceId } });
    const { readFile } = await import('fs/promises');
    const { join } = await import('path');
    return readFile(join(process.env.STOCKAGE_DIR ?? join(process.cwd(), 'stockage'), doc.cleStockage), 'utf8');
  }

  @Post('dossiers/:id/envoi')
  envoi(@Ctx() c: Contexte, @Param('id', ParseUUIDPipe) id: string, @Body() b: unknown) {
    return this.s.enregistrerEnvoi(c.agenceId, id, zEnvoi.parse(b), c.utilisateurId);
  }

  @Post('dossiers/:id/accuse-reception')
  ar(@Ctx() c: Contexte, @Param('id', ParseUUIDPipe) id: string, @Body() b: unknown) {
    const { date } = z.object({ date: zDate }).parse(b);
    return this.prisma.$transaction((tx) => this.s.appliquer(c.agenceId, id, { type: 'AR_RECU', date }, c.utilisateurId, tx));
  }

  @Post('dossiers/:id/resiliation')
  @Roles('AGENT_TITULAIRE')
  resilier(@Ctx() c: Contexte, @Param('id', ParseUUIDPipe) id: string, @Body() b: unknown) {
    const { date } = z.object({ date: zDate.optional() }).parse(b ?? {});
    return this.prisma.$transaction((tx) => this.s.appliquer(c.agenceId, id, { type: 'RESILIATION_NOTIFIEE', date: date ?? aujourdhuiTunis() }, c.utilisateurId, tx));
  }

  @Post('dossiers/:id/recouvrement')
  @Roles('AGENT_TITULAIRE')
  recouvrement(@Ctx() c: Contexte, @Param('id', ParseUUIDPipe) id: string, @Body() b: unknown) {
    const { date } = z.object({ date: zDate.optional() }).parse(b ?? {});
    return this.prisma.$transaction((tx) => this.s.appliquer(c.agenceId, id, { type: 'MISE_EN_RECOUVREMENT', date: date ?? aujourdhuiTunis() }, c.utilisateurId, tx));
  }
}

@Module({ controllers: [Art11Controller], providers: [Art11Service], exports: [Art11Service] })
export class Art11Module {}
