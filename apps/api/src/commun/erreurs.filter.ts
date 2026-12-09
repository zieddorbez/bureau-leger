import { ArgumentsHost, Catch, ExceptionFilter, HttpException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { ErreurArt11 } from '@bureau/core';
import { ZodError } from 'zod';

/** Erreurs au format RFC 7807 (application/problem+json), messages en français. */
@Catch()
export class ErreursFilter implements ExceptionFilter {
  catch(e: unknown, host: ArgumentsHost) {
    const res = host.switchToHttp().getResponse();
    let status = 500;
    let title = 'Erreur interne';
    let detail: unknown;
    if (e instanceof ZodError) {
      status = 400; title = 'Données invalides';
      detail = e.issues.map((i) => ({ champ: i.path.join('.'), message: i.message }));
    } else if (e instanceof ErreurArt11) {
      status = 409; title = 'Règle Article 11'; detail = e.message;
    } else if (e instanceof ErreurMetier) {
      status = e.status; title = e.message; detail = e.detail;
    } else if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
      status = 409; title = 'Doublon'; detail = `Valeur déjà utilisée : ${String(e.meta?.target ?? '')}`;
    } else if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2025') {
      status = 404; title = 'Introuvable';
    } else if (e instanceof Error && /Mois \d{4}-\d{2} clôturé/.test(e.message)) {
      // Garde-fou PostgreSQL (trigger chk_periode_cloturee) : le message de la base est repris tel quel.
      status = 409; title = 'Période clôturée'; detail = /Mois \d{4}-\d{2} clôturé[^"\n]*/.exec(e.message)?.[0];
    } else if (e instanceof HttpException) {
      status = e.getStatus(); title = e.message;
    } else {
      console.error(e);
    }
    res.status(status).type('application/problem+json').json({ status, title, detail });
  }
}

export class ErreurMetier extends Error {
  constructor(message: string, public readonly status = 422, public readonly detail?: unknown) {
    super(message);
  }
}
