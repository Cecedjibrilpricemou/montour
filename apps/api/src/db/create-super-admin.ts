/**
 * Premier compte d'un serveur neuf : un super-administrateur (l'éditeur), qui crée ensuite le
 * client et ses agences depuis l'écran « Clients ».
 * Usage : node dist/db/create-super-admin.js <e-mail> "<Nom complet>"
 * Le mot de passe, tiré au hasard, est affiché une seule fois.
 */
import { generatePassword } from '../auth/password.js';
import { NestFactory } from '@nestjs/core';
import { AppModule } from '../app.module.js';
import { UsersService } from '../auth/users.service.js';

const [email, fullName] = process.argv.slice(2);
if (!email || !fullName || !/^\S+@\S+\.\S+$/.test(email)) {
  console.error('Usage : node dist/db/create-super-admin.js <e-mail> "<Nom complet>"');
  process.exit(1);
}

const password = generatePassword();

const app = await NestFactory.createApplicationContext(AppModule, { logger: ['error'] });
try {
  const users = app.get(UsersService);
  if (await users.findByEmail(email)) {
    console.error(`Un compte existe déjà avec ${email}.`);
    process.exitCode = 1;
  } else {
    await users.create({ email, fullName, password, roles: ['SUPER_ADMIN'], organizationId: null, agencyId: null });
    console.log(`Super-administrateur créé : ${email}`);
    console.log(`Mot de passe (affiché une seule fois, à changer) : ${password}`);
  }
} finally {
  await app.close();
}
