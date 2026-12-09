import { Global, Module } from '@nestjs/common';
import { PrismaService, PrismaSysteme } from './prisma.service';
import { ChiffrementService } from './chiffrement.service';
import { ParametresService } from './parametres.service';
import { DocumentsController } from './stockage';
import { CourrielService } from './courriel';

import { SanteController } from './sante';

@Global()
@Module({ controllers: [DocumentsController, SanteController], providers: [PrismaService, PrismaSysteme, ChiffrementService, ParametresService, CourrielService], exports: [PrismaService, PrismaSysteme, ChiffrementService, ParametresService, CourrielService] })
export class CommunModule {}
