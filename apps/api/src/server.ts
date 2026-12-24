import 'dotenv/config';
import Fastify from 'fastify';
import cors from '@fastify/cors';
import jwt from '@fastify/jwt';
import { env } from './lib/env';
import authPlugin from './lib/auth';
import errorPlugin from './lib/errorsPlugin';
import authRoutes from './routes/auth';
import masterRoutes from './routes/masters';
import workerRoutes from './routes/workers';
import attendanceRoutes from './routes/attendance';
import { deviceRoutes, iclockRoutes } from './routes/devices';
import moneyRoutes from './routes/money';
import vendorBillRoutes from './routes/vendorBills';
import dashboardRoutes from './routes/dashboard';
import hisabRoutes from './routes/hisab';
import departRoutes from './routes/depart';

export async function buildApp() {
  const app = Fastify({ logger: { level: process.env.LOG_LEVEL ?? 'info' }, bodyLimit: 12 * 1024 * 1024, trustProxy: true });
  await app.register(cors, { origin: env.CORS_ORIGIN, credentials: true });
  await app.register(jwt, { secret: env.JWT_SECRET });
  await app.register(errorPlugin);
  await app.register(authPlugin);
  app.get('/api/health', async () => ({ status: 'up', time: new Date().toISOString() }));
  await app.register(authRoutes);
  await app.register(masterRoutes);
  await app.register(workerRoutes);
  await app.register(attendanceRoutes);
  await app.register(deviceRoutes);
  await app.register(moneyRoutes);
  await app.register(vendorBillRoutes);
  await app.register(dashboardRoutes);
  await app.register(hisabRoutes);
  await app.register(departRoutes);
  await app.register(iclockRoutes); // encapsulated: its catch-all text parser stays inside
  return app;
}

const app = await buildApp();
app.listen({ port: env.PORT, host: '0.0.0.0' }).catch((e) => {
  app.log.error(e);
  process.exit(1);
});
