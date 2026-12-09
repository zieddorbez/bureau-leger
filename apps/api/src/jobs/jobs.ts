import { Body, Controller, Get, Injectable, Logger, Module, Post } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { z } from 'zod';
import { Art11Module } from '../art11/art11.module';
import { Art11Service } from '../art11/art11.service';
import { verifierChaine } from '../commun/audit.interceptor';
import { Ctx, Roles, type Contexte } from '../commun/contexte';
import { aujourdhuiTunis } from '../commun/dates';
import { PrismaService } from '../commun/prisma.service';
import { zDate } from '../commun/zod';

/**
 * Tâches planifiées (MVP : @nestjs/schedule dans le processus API).
 * Tranche suivante : BullMQ + Redis (reprises, dead-letter, relances SMS/WhatsApp).
 */
@Injectable()
export class JobsService {
  private readonly log = new Logger('Jobs');
  constructor(private readonly art11: Art11Service) {}

  @Cron('5 0 * * *', { name: 'art11.tick', timeZone: 'Africa/Tunis', disabled: process.env.CRON_DESACTIVE === '1' })
  async art11Quotidien() {
    const r = await this.art11.tick(aujourdhuiTunis());
    this.log.log(`art11.tick : ${r.traites} dossiers examinés, ${r.transitions} transitions`);
  }
}

@Controller('jobs')
export class JobsController {
  constructor(private readonly art11: Art11Service, private readonly prisma: PrismaService) {}

  /** Rejouer le passage quotidien de l'automate pour une date (démonstration / rattrapage). */
  @Post('art11/tick')
  @Roles('AGENT_TITULAIRE')
  tick(@Body() b: unknown) {
    const { date } = z.object({ date: zDate.optional() }).parse(b ?? {});
    return this.art11.tick(date ?? aujourdhuiTunis());
  }

  @Get('audit/verification')
  @Roles('AGENT_TITULAIRE')
  audit(@Ctx() c: Contexte) {
    return verifierChaine(this.prisma, c.agenceId);
  }
}

@Module({ imports: [Art11Module], controllers: [JobsController], providers: [JobsService] })
export class JobsModule {}
