import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { Prisma, PrismaClient } from '@prisma/client';
import { AsyncLocalStorage } from 'node:async_hooks';

type Tx = Prisma.TransactionClient;
const contexteRls = new AsyncLocalStorage<{ tx: Tx; agenceId: string }>();
const DELEGUES = new Set<string>([
  ...Object.values(Prisma.ModelName).map((m) => m.charAt(0).toLowerCase() + m.slice(1)),
  '$queryRaw', '$executeRaw', '$queryRawUnsafe', '$executeRawUnsafe', '$transaction',
]);

/**
 * Client du rôle applicatif `bureau_app`, soumis au cloisonnement RLS.
 *
 * Chaque requête authentifiée s'exécute dans UNE transaction qui commence par
 * `set_config('app.agence_id', <agence>, true)` (portée : la transaction). Pour ne pas réécrire
 * les services, ce client est un proxy : à l'intérieur de `avecAgence`, `this.prisma.client`,
 * `this.prisma.$queryRaw`… sont redirigés vers la transaction en cours, et `$transaction(fn)`
 * imbriqué réutilise cette transaction. Hors contexte, les politiques ne laissent rien voir.
 */
@Injectable()
export class PrismaService extends PrismaClient implements OnModuleInit, OnModuleDestroy {
  constructor() {
    super({ datasourceUrl: process.env.DATABASE_URL });
    return new Proxy(this, {
      get(cible, prop) {
        const store = contexteRls.getStore();
        if (store && typeof prop === 'string' && DELEGUES.has(prop)) {
          if (prop === '$transaction') {
            return (arg: unknown) =>
              typeof arg === 'function'
                ? (arg as (tx: Tx) => Promise<unknown>)(store.tx)
                : (async () => {
                    const r: unknown[] = [];
                    for (const p of arg as Promise<unknown>[]) r.push(await p);
                    return r;
                  })();
          }
          return (store.tx as any)[prop];
        }
        const v = Reflect.get(cible, prop, cible);
        return typeof v === 'function' && prop !== 'constructor' ? v.bind(cible) : v;
      },
    });
  }

  /** Exécute `fn` dans une transaction où seules les données de `agenceId` sont visibles. */
  async avecAgence<T>(agenceId: string, fn: () => Promise<T>): Promise<T> {
    const courant = contexteRls.getStore();
    if (courant) {
      if (courant.agenceId !== agenceId) throw new Error('Changement d’agence interdit dans une même transaction');
      return fn();
    }
    return super.$transaction(
      async (tx) => {
        await tx.$executeRaw`SELECT set_config('app.agence_id', ${agenceId}, true)`;
        return contexteRls.run({ tx, agenceId }, fn);
      },
      { timeout: 60_000, maxWait: 10_000 },
    );
  }

  agenceCourante(): string | undefined {
    return contexteRls.getStore()?.agenceId;
  }

  async onModuleInit() {
    await this.$connect();
  }
  async onModuleDestroy() {
    await this.$disconnect();
  }
}

/**
 * Client du propriétaire du schéma (DIRECT_URL), NON soumis au RLS. Usage limité et explicite :
 * authentification (recherche par e-mail ou par jeton), journal d'audit, liens publics, tâches planifiées
 * qui parcourent les agences.
 */
@Injectable()
export class PrismaSysteme extends PrismaClient implements OnModuleInit, OnModuleDestroy {
  constructor() {
    super({ datasourceUrl: process.env.DIRECT_URL ?? process.env.DATABASE_URL });
  }
  async onModuleInit() {
    await this.$connect();
  }
  async onModuleDestroy() {
    await this.$disconnect();
  }
}
