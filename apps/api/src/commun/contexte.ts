import { CallHandler, CanActivate, createParamDecorator, ExecutionContext, ForbiddenException, Injectable, NestInterceptor, SetMetadata, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Role } from '@prisma/client';
import { from, lastValueFrom, Observable } from 'rxjs';
import { empreinte } from '../auth/secrets';
import { SECURITE } from '../auth/securite';
import { ErreurMetier } from './erreurs.filter';
import { PrismaService, PrismaSysteme } from './prisma.service';

export interface Contexte {
  agenceId: string;
  utilisateurId: string;
  role: Role;
  sessionId?: string;
}

export const ROLES = 'roles';
/** Restreint une route à certains rôles (RBAC). Sans décorateur : tous les rôles internes. */
export const Roles = (...roles: Role[]) => SetMetadata(ROLES, roles);
export const Public = () => SetMetadata('public', true);
/** Routes du compte personnel (déconnexion, mot de passe…) : permises au comptable et avant le changement de mot de passe imposé. */
export const Compte = () => SetMetadata('compte', true);

export const Ctx = createParamDecorator((_: unknown, ctx: ExecutionContext): Contexte => ctx.switchToHttp().getRequest().contexte);

/**
 * Authentification par session opaque : en-tête `Authorization: Bearer <jeton>` (le navigateur ne voit jamais
 * ce jeton, gardé par le serveur web dans un cookie httpOnly). Session révocable immédiatement, expirée
 * après inactivité ou au bout de la durée maximale.
 */
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(private readonly sys: PrismaSysteme, private readonly reflector: Reflector) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const meta = <T>(cle: string) => this.reflector.getAllAndOverride<T>(cle, [ctx.getHandler(), ctx.getClass()]);
    if (meta<boolean>('public')) return true;
    const req = ctx.switchToHttp().getRequest();
    const entete = String(req.headers['authorization'] ?? '');
    const jeton = /^Bearer ([A-Za-z0-9_-]{43})$/.exec(entete)?.[1];
    if (!jeton) throw new UnauthorizedException('Connexion requise');
    const s = await this.sys.sessionUtilisateur.findUnique({ where: { tokenHash: empreinte(jeton) }, include: { utilisateur: true } });
    const maintenant = new Date();
    if (!s || s.revoqueLe || s.expireLe <= maintenant) throw new UnauthorizedException('Session expirée : reconnectez-vous');
    if (maintenant.getTime() - s.derniereActivite.getTime() > SECURITE.inactiviteMinutes * 60_000) {
      await this.sys.sessionUtilisateur.update({ where: { id: s.id }, data: { revoqueLe: maintenant, motifRevocation: 'INACTIVITE' } });
      throw new UnauthorizedException('Session expirée après inactivité : reconnectez-vous');
    }
    const u = s.utilisateur;
    if (!u.actif) throw new UnauthorizedException('Compte désactivé');
    if (u.role === 'CLIENT_PORTAIL') throw new ForbiddenException('Accès réservé au cabinet');
    if (maintenant.getTime() - s.derniereActivite.getTime() > 60_000) {
      await this.sys.sessionUtilisateur.update({ where: { id: s.id }, data: { derniereActivite: maintenant } });
    }
    req.contexte = { agenceId: u.agenceId, utilisateurId: u.id, role: u.role, sessionId: s.id } satisfies Contexte;

    const compte = meta<boolean>('compte');
    if (u.doitChangerMotDePasse && !compte) throw new ErreurMetier('Mot de passe à changer', 403, 'MOT_DE_PASSE_A_CHANGER');
    const roles = meta<Role[] | undefined>(ROLES);
    if (roles && !roles.includes(u.role)) throw new ForbiddenException(`Action réservée : ${roles.join(', ')}`);
    // Le comptable est en lecture seule sur toute l'API (hors son propre compte).
    if (u.role === 'COMPTABLE_LECTURE' && req.method !== 'GET' && !compte) throw new ForbiddenException('Profil comptable en lecture seule');
    return true;
  }
}

/**
 * Exécute chaque requête authentifiée dans une transaction cloisonnée à l'agence de l'utilisateur
 * (RLS PostgreSQL, voir PrismaService.avecAgence). En cas d'erreur, toute la requête est annulée.
 */
@Injectable()
export class CloisonnementInterceptor implements NestInterceptor {
  constructor(private readonly prisma: PrismaService) {}

  intercept(ctx: ExecutionContext, next: CallHandler): Observable<unknown> {
    const c: Contexte | undefined = ctx.switchToHttp().getRequest().contexte;
    if (!c) return next.handle();
    return from(this.prisma.avecAgence(c.agenceId, () => lastValueFrom(next.handle(), { defaultValue: undefined })));
  }
}
