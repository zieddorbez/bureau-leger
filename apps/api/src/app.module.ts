import { Module } from '@nestjs/common';
import { APP_FILTER, APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import { ScheduleModule } from '@nestjs/schedule';
import { CommunModule } from './commun/commun.module';
import { AuthGuard, CloisonnementInterceptor } from './commun/contexte';
import { AuthModule } from './auth/auth';
import { AuditInterceptor } from './commun/audit.interceptor';
import { ErreursFilter } from './commun/erreurs.filter';
import { ClientsModule } from './clients/clients';
import { PolicesModule } from './polices/polices';
import { QuittancesModule } from './quittances/quittances';
import { Art11Module } from './art11/art11.module';
import { ActionDuJourModule } from './action-du-jour/action-du-jour';
import { JobsModule } from './jobs/jobs';
import { CommissionsModule } from './commissions/commissions';
import { BordereauxModule } from './bordereaux/bordereaux';
import { TresorerieModule } from './tresorerie/tresorerie';
import { SinistresModule } from './sinistres/sinistres';
import { ReclamationsModule } from './reclamations/reclamations';
import { BanqueModule } from './banque/banque';
import { InscriptionModule } from './inscription/inscription';
import { MessagesModule } from './messages/messages';

@Module({
  imports: [ScheduleModule.forRoot(), CommunModule, AuthModule, ClientsModule, PolicesModule, QuittancesModule, Art11Module, ActionDuJourModule, JobsModule, CommissionsModule, BordereauxModule, TresorerieModule, SinistresModule, ReclamationsModule, BanqueModule, InscriptionModule, MessagesModule],
  providers: [
    { provide: APP_GUARD, useClass: AuthGuard },
    { provide: APP_INTERCEPTOR, useClass: AuditInterceptor },
    { provide: APP_INTERCEPTOR, useClass: CloisonnementInterceptor },
    { provide: APP_FILTER, useClass: ErreursFilter },
  ],
})
export class AppModule {}
