import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { ConsoleLogger } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module';
import { exigerConfiguration } from './commun/configuration';

// Montants en millimes : BigInt (PostgreSQL BIGINT) sérialisé en nombre JSON (entier sûr jusqu'à 9 × 10^15 millimes).
(BigInt.prototype as any).toJSON = function () {
  return Number(this);
};

export async function creerApp() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    // Production : une ligne JSON par événement (lisible par les outils de supervision), sans couleurs.
    logger: process.env.NODE_ENV === 'test' ? false : process.env.NODE_ENV === 'production' ? new ConsoleLogger({ json: true, colors: false, logLevels: ['log', 'warn', 'error', 'fatal'] }) : undefined, rawBody: true /* signature des webhooks Meta */ });
  app.setGlobalPrefix('api/v1');
  // Bordereaux et certificats transmis en JSON (CSV en texte, pièces en base64).
  app.useBodyParser('json', { limit: '8mb' });
  // L'API n'est appelée que par le serveur web : l'adresse du visiteur arrive dans X-Forwarded-For.
  // Ne faire confiance qu'aux mandataires désignés (par défaut, la machine locale).
  app.set('trust proxy', process.env.TRUST_PROXY ?? 'loopback');
  app.enableCors({ origin: process.env.WEB_ORIGIN ?? process.env.URL_WEB ?? 'http://localhost:3000' });
  // Arrêt propre (SIGTERM de Docker) : requêtes en cours terminées, connexions à la base fermées.
  app.enableShutdownHooks();
  return app;
}

if (require.main === module) {
  exigerConfiguration();
  creerApp().then((app) => app.listen(Number(process.env.PORT ?? 4000)));
}
