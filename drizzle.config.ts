import { defineConfig } from 'drizzle-kit'

export default defineConfig({
  dialect: 'postgresql',
  schema: ['./src/db/schema.ts', './src/db/authSchema.ts', './src/db/oauthSchema.ts'],
  out: './drizzle',
})
