import 'dotenv/config';
import path from 'node:path';

export const env = {
  PORT: Number(process.env.PORT ?? 4000),
  DATABASE_URL: process.env.DATABASE_URL ?? 'postgres://lab:lab@localhost:5432/lab',
  JWT_SECRET: process.env.JWT_SECRET ?? 'dev-secret-change-me',
  CORS_ORIGIN: (process.env.CORS_ORIGIN ?? 'http://localhost:5173').split(','),
  UPLOAD_DIR: path.resolve(process.env.UPLOAD_DIR ?? './uploads'),
  SEED_ADMIN_USERNAME: process.env.SEED_ADMIN_USERNAME ?? 'admin',
  SEED_ADMIN_PASSWORD: process.env.SEED_ADMIN_PASSWORD ?? 'Admin@1234',
};
if (process.env.NODE_ENV === 'production' && env.JWT_SECRET === 'dev-secret-change-me') throw new Error('JWT_SECRET must be set in production');
