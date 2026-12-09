import { CallHandler, ExecutionContext, Injectable, NestInterceptor } from '@nestjs/common';
import { createHash } from 'crypto';
import { Observable, tap } from 'rxjs';
import { PrismaClient } from '@prisma/client';
import { PrismaSysteme } from './prisma.service';
import type { Contexte } from './contexte';

const ACTIONS: Record<string, string> = { GET: 'READ', POST: 'CREATE', PUT: 'UPDATE', PATCH: 'UPDATE', DELETE: 'DELETE' };

/**
 * Journal d'audit (Loi organique 2004-63, art. 19) : qui a consulté / modifié quoi et quand.
 * Chaque ligne est chaînée à la précédente de la même agence (hash = sha256(prevHash ‖ contenu)) ;
 * la table refuse UPDATE/DELETE/TRUNCATE (trigger). Les valeurs sensibles ne sont jamais journalisées.
 */
@Injectable()
export class AuditInterceptor implements NestInterceptor {
  constructor(private readonly prisma: PrismaSysteme) {}

  intercept(ctx: ExecutionContext, next: CallHandler): Observable<unknown> {
    const req = ctx.switchToHttp().getRequest();
    return next.handle().pipe(
      tap(async () => {
        const c: Contexte | undefined = req.contexte;
        if (!c) return;
        const segments = (req.route?.path ?? req.path).split('/').filter((x: string) => x && x !== 'api' && x !== 'v1');
        await journaliser(this.prisma, {
          agenceId: c.agenceId,
          acteurId: c.utilisateurId,
          acteurRole: c.role,
          action: ACTIONS[req.method] ?? req.method,
          entite: segments[0] ?? 'racine',
          entiteId: req.params?.id ?? '-',
          champs: req.method === 'GET' ? [] : Object.keys(req.body ?? {}),
          ip: req.ip,
          userAgent: req.headers['user-agent'],
        }).catch((e) => console.error('Échec du journal d’audit', e));
      }),
    );
  }
}

export async function journaliser(
  prisma: PrismaClient,
  l: { agenceId: string; acteurId?: string; acteurRole?: string; action: string; entite: string; entiteId: string; champs: string[]; ip?: string; userAgent?: string },
) {
  await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${l.agenceId}))`;
    const prev = await tx.auditLog.findFirst({ where: { agenceId: l.agenceId }, orderBy: { id: 'desc' }, select: { hash: true } });
    const prevHash = prev?.hash ?? 'GENESE';
    const horodatage = new Date();
    const contenu = JSON.stringify({ ...l, horodatage: horodatage.toISOString() });
    const hash = createHash('sha256').update(prevHash).update(contenu).digest('hex');
    await tx.auditLog.create({ data: { ...l, horodatage, prevHash, hash } });
  });
}

/** Vérifie l'intégrité de la chaîne d'audit d'une agence (job nocturne). */
export async function verifierChaine(prisma: PrismaClient, agenceId: string): Promise<{ ok: boolean; lignes: number; rupture?: string }> {
  const lignes = await prisma.auditLog.findMany({ where: { agenceId }, orderBy: { id: 'asc' } });
  let prev = 'GENESE';
  for (const l of lignes) {
    const contenu = JSON.stringify({
      agenceId: l.agenceId, acteurId: l.acteurId ?? undefined, acteurRole: l.acteurRole ?? undefined, action: l.action,
      entite: l.entite, entiteId: l.entiteId, champs: l.champs, ip: l.ip ?? undefined, userAgent: l.userAgent ?? undefined,
      horodatage: l.horodatage.toISOString(),
    });
    const h = createHash('sha256').update(prev).update(contenu).digest('hex');
    if (l.prevHash !== prev || l.hash !== h) return { ok: false, lignes: lignes.length, rupture: String(l.id) };
    prev = l.hash;
  }
  return { ok: true, lignes: lignes.length };
}
