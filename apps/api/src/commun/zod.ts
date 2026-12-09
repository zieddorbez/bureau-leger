import { z } from 'zod';

export const zDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Format attendu AAAA-MM-JJ');
/** Montant en millimes (entier). 1 DT = 1 000 millimes. */
export const zMillimes = z.number().int('Montant en millimes entiers');
export const zAdresse = z.object({
  ligne1: z.string().min(3),
  codePostal: z.string().regex(/^\d{4}$/, 'Code postal tunisien à 4 chiffres'),
  ville: z.string().min(2),
});
export type AdresseDto = z.infer<typeof zAdresse>;
